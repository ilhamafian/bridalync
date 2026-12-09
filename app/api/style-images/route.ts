import { NextRequest } from "next/server";
import { WithId } from "mongodb";

import { StyleImageModel } from "@/models/StyleImage";
import { toIdString } from "@/schemas/objectId";
import {
  styleImageBulkInputSchema,
  styleImageSchema,
  type StyleImage,
} from "@/schemas/styleImageSchema";
import { isOnboardingComplete } from "@/schemas/userSchema";
import { createResponse, handleError } from "@/utils/apiHelper";
import { getSessionUser } from "@/utils/auth/session";

function serializeStyleImage(item: WithId<StyleImage>) {
  return {
    _id: toIdString(item._id),
    url: item.url,
  };
}

async function getAuthorizedUserId() {
  const user = await getSessionUser();
  if (!user || !isOnboardingComplete(user.onboarding)) return null;
  const userId = toIdString(user._id);
  return userId || null;
}

export async function GET() {
  try {
    const userId = await getAuthorizedUserId();
    if (!userId) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const images = await new StyleImageModel().getByUserId(userId);
    return createResponse({
      images: images.map(serializeStyleImage),
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getAuthorizedUserId();
    if (!userId) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const body = await req.json();
    const parsed = styleImageBulkInputSchema.safeParse(body);
    if (!parsed.success) {
      return createResponse({ error: parsed.error.format() }, 400);
    }

    const model = new StyleImageModel();
    const uniqueUrls = Array.from(new Set(parsed.data.urls));
    const created = await Promise.all(
      uniqueUrls.map((url) =>
        model.create(
          styleImageSchema.parse({
            user_id: userId,
            url,
          })
        )
      )
    );

    return createResponse(
      { images: created.map(serializeStyleImage) },
      201
    );
  } catch (error) {
    return handleError(error);
  }
}
