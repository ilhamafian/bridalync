import { NextRequest } from "next/server";
import { WithId } from "mongodb";

import { StyleModel } from "@/models/Style";
import {
  styleInputSchema,
  styleSchema,
  type Style,
} from "@/schemas/styleSchema";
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

export async function GET() {
  try {
    const auth = await getAuthorizedUser();
    if (!auth) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const styles = await new StyleModel().find(
      { user_id: auth.userId },
      { sort: { order: 1 } }
    );

    return createResponse({
      styles: styles.map(serializeStyle),
    });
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
    const parsed = styleInputSchema.safeParse(body);
    if (!parsed.success) {
      return createResponse({ error: parsed.error.format() }, 400);
    }

    const assigned = styleRoleForSave(auth.roles, parsed.data.role);
    if (!assigned.ok) {
      return createResponse({ error: assigned.error }, 400);
    }

    const imageError = await findDuplicateStyleImageError(
      auth.userId,
      parsed.data.variants.map((v) => v.image_url ?? "")
    );
    if (imageError) {
      return createResponse({ error: imageError }, 400);
    }

    const created = await new StyleModel().create(
      styleSchema.parse({
        ...parsed.data,
        role: assigned.role,
        user_id: auth.userId,
      })
    );

    return createResponse({ style: serializeStyle(created) }, 201);
  } catch (error) {
    return handleError(error);
  }
}
