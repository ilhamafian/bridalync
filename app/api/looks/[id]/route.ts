import { NextRequest } from "next/server";
import { WithId } from "mongodb";

import { LookModel } from "@/models/Look";
import { lookUpdateSchema, type Look } from "@/schemas/lookSchema";
import { toIdString } from "@/schemas/objectId";
import { createResponse, handleError } from "@/utils/apiHelper";
import { requireCatalogUser } from "@/utils/booking/catalogAccess.server";
import { lookRoleForSave } from "@/utils/booking/catalogRoles";

function serializeLook(look: WithId<Look>) {
  return {
    ...look,
    _id: toIdString(look._id),
  };
}

async function getAuthorizedUser() {
  return requireCatalogUser("looks");
}

async function getOwnedLook(id: string, userId: string) {
  const look = await new LookModel().findById(id);
  if (!look || look.user_id !== userId) {
    return null;
  }
  return look;
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getAuthorizedUser();
    if (!auth) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const { id } = await params;
    const existing = await getOwnedLook(id, auth.userId);
    if (!existing) {
      return createResponse({ error: "Look not found" }, 404);
    }

    const body = await req.json();
    const parsed = lookUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return createResponse({ error: parsed.error.format() }, 400);
    }

    const assigned = lookRoleForSave(auth.roles);
    if (!assigned.ok) {
      return createResponse({ error: assigned.error }, 400);
    }

    await new LookModel().update(
      id,
      { ...parsed.data, role: assigned.role } as Partial<Look>,
      lookUpdateSchema
    );

    const updated = await new LookModel().findById(id);
    if (!updated) {
      return createResponse({ error: "Look not found" }, 404);
    }

    return createResponse({ look: serializeLook(updated) });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getAuthorizedUser();
    if (!auth) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const { id } = await params;
    const existing = await getOwnedLook(id, auth.userId);
    if (!existing) {
      return createResponse({ error: "Look not found" }, 404);
    }

    await new LookModel().delete(id);
    return createResponse({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
