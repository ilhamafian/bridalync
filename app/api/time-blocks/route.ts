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

export async function GET() {
  try {
    const userId = await getAuthorizedUserId();
    if (!userId) return createResponse({ error: "Unauthorized" }, 401);
    const blocks = await timeBlockModel.findByUserId(userId);
    return createResponse({ time_blocks: blocks.map(serializeTimeBlock) });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getAuthorizedUserId();
    if (!userId) return createResponse({ error: "Unauthorized" }, 401);
    await timeBlockModel.ensureIndexes().catch(() => undefined);
    const parsed = timeBlockInputSchema.safeParse(await req.json());
    if (!parsed.success) {
      return createResponse({ error: parsed.error.issues[0]?.message ?? "Check the block." }, 400);
    }
    const created = await timeBlockModel.create({
      ...parsed.data,
      user_id: userId,
    });
    return createResponse({ time_block: serializeTimeBlock(created) }, 201);
  } catch (error) {
    return handleError(error);
  }
}
