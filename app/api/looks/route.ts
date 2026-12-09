import { NextRequest } from "next/server";
import { WithId } from "mongodb";

import { LookModel } from "@/models/Look";
import { lookInputSchema, lookSchema, type Look } from "@/schemas/lookSchema";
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

/** Looks belong to makeup artists only. */
async function getAuthorizedUser() {
  return requireCatalogUser("looks");
}

export async function GET() {
  try {
    const auth = await getAuthorizedUser();
    if (!auth) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const looks = await new LookModel().find(
      { user_id: auth.userId },
      { sort: { order: 1 } }
    );

    return createResponse({ looks: looks.map(serializeLook) });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await getAuthorizedUser();
    if (!auth) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const body = await req.json();
    const parsed = lookInputSchema.safeParse(body);
    if (!parsed.success) {
      return createResponse({ error: parsed.error.format() }, 400);
    }

    const assigned = lookRoleForSave(auth.roles);
    if (!assigned.ok) {
      return createResponse({ error: assigned.error }, 400);
    }

    const created = await new LookModel().create(
      lookSchema.parse({
        ...parsed.data,
        role: assigned.role,
        user_id: auth.userId,
      })
    );

    return createResponse({ look: serializeLook(created) }, 201);
  } catch (error) {
    return handleError(error);
  }
}
