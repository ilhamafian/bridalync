import { NextRequest } from "next/server";
import { WithId } from "mongodb";

import { StyleModel } from "@/models/Style";
import { styleUpdateSchema, type Style } from "@/schemas/styleSchema";
import { toIdString } from "@/schemas/objectId";
import { createResponse, handleError } from "@/utils/apiHelper";
import { requireCatalogUser } from "@/utils/booking/catalogAccess.server";
import { styleRoleForSave } from "@/utils/booking/catalogRoles";
import { findDuplicateStyleImageError } from "@/utils/booking/styleImageUsage.server";

function serializeStyle(style: WithId<Style>) {
  return {
    ...style,
    _id: toIdString(style._id),
  };
}

async function getAuthorizedUser() {
  return requireCatalogUser("styles");
}

async function getOwnedStyle(id: string, userId: string) {
  const style = await new StyleModel().findById(id);
  if (!style || style.user_id !== userId) {
    return null;
  }
  return style;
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
    const existing = await getOwnedStyle(id, auth.userId);
    if (!existing) {
      return createResponse({ error: "Style not found" }, 404);
    }

    const body = await req.json();
    const parsed = styleUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return createResponse({ error: parsed.error.format() }, 400);
    }

    const assigned = styleRoleForSave(auth.roles, parsed.data.role, existing.role);
    if (!assigned.ok) {
      return createResponse({ error: assigned.error }, 400);
    }

    if (parsed.data.variants) {
      const imageError = await findDuplicateStyleImageError(
        auth.userId,
        parsed.data.variants.map((v) => v.image_url ?? ""),
        id
      );
      if (imageError) {
        return createResponse({ error: imageError }, 400);
      }
    }

    await new StyleModel().update(
      id,
      { ...parsed.data, role: assigned.role } as Partial<Style>,
      styleUpdateSchema
    );

    const updated = await new StyleModel().findById(id);
    if (!updated) {
      return createResponse({ error: "Style not found" }, 404);
    }

    return createResponse({ style: serializeStyle(updated) });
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
    const existing = await getOwnedStyle(id, auth.userId);
    if (!existing) {
      return createResponse({ error: "Style not found" }, 404);
    }

    await new StyleModel().delete(id);
    return createResponse({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
