import { NextRequest } from "next/server";

import { StyleImageModel } from "@/models/StyleImage";
import { toIdString } from "@/schemas/objectId";
import { isOnboardingComplete } from "@/schemas/userSchema";
import { createResponse, handleError } from "@/utils/apiHelper";
import { getSessionUser } from "@/utils/auth/session";
import { findDuplicateStyleImageError } from "@/utils/booking/styleImageUsage.server";

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user || !isOnboardingComplete(user.onboarding)) {
      return createResponse({ error: "Unauthorized" }, 401);
    }
    const userId = toIdString(user._id);
    if (!userId) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const { id } = await params;
    const model = new StyleImageModel();
    const existing = await model.findById(id);
    if (!existing || existing.user_id !== userId) {
      return createResponse({ error: "Image not found" }, 404);
    }

    const inUseError = await findDuplicateStyleImageError(userId, [existing.url]);
    if (inUseError) {
      return createResponse(
        { error: "Remove this image from its style before deleting it." },
        409
      );
    }

    await model.delete(id);
    return createResponse({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
