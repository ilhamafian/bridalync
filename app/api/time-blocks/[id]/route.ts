import { NextRequest } from "next/server";

import { timeBlockModel, serializeTimeBlock } from "@/models/TimeBlock";
import { toIdString } from "@/schemas/objectId";
import { timeBlockInputSchema } from "@/schemas/timeBlockSchema";
import { isOnboardingComplete } from "@/schemas/userSchema";
import { createResponse, handleError } from "@/utils/apiHelper";
import { getSessionUser } from "@/utils/auth/session";

async function getAuthorizedUserId() {
  const user = await getSessionUser();
  if (!user || !isOnboardingComplete(user.onboarding)) return null;
  return toIdString(user._id) || null;
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getAuthorizedUserId();
    if (!userId) return createResponse({ error: "Unauthorized" }, 401);
    const { id } = await params;
    const existing = await timeBlockModel.findById(id);
    if (!existing || existing.user_id !== userId) {
      return createResponse({ error: "Block not found" }, 404);
    }
    const parsed = timeBlockInputSchema.safeParse(await req.json());
    if (!parsed.success) {
      return createResponse({ error: parsed.error.issues[0]?.message ?? "Check the block." }, 400);
    }
    await timeBlockModel.update(id, { ...parsed.data, user_id: userId });
    const saved = await timeBlockModel.findById(id);
    if (!saved) return createResponse({ error: "Block not found" }, 404);
    return createResponse({ time_block: serializeTimeBlock(saved) });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getAuthorizedUserId();
    if (!userId) return createResponse({ error: "Unauthorized" }, 401);
    const { id } = await params;
    const existing = await timeBlockModel.findById(id);
    if (!existing || existing.user_id !== userId) {
      return createResponse({ error: "Block not found" }, 404);
    }
    await timeBlockModel.deleteForUser(userId, id);
    return createResponse({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
