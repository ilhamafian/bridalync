import { NextRequest } from "next/server";

import { toIdString } from "@/schemas/objectId";
import { isOnboardingComplete } from "@/schemas/userSchema";
import { createResponse, handleError } from "@/utils/apiHelper";
import { getSessionUser } from "@/utils/auth/session";
import {
  availabilityRequestSchema,
  listEventStarts,
} from "@/utils/booking/publicAvailability.server";

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    const userId = user?._id ? toIdString(user._id) : "";
    if (!userId || !user || !isOnboardingComplete(user.onboarding)) {
      return createResponse({ error: "Unauthorized" }, 401);
    }
    const parsed = availabilityRequestSchema.safeParse(await req.json());
    if (!parsed.success) {
      return createResponse({ error: "Check the date and try again." }, 400);
    }
    const result = await listEventStarts(userId, parsed.data, {
      travelPolicy: "warn",
      applyTravelBuffers: false,
    });
    if (!result) return createResponse({ error: "Event not found" }, 404);
    if ("unavailable" in result) {
      return createResponse({ error: "This account books by time slot." }, 400);
    }
    return createResponse(result);
  } catch (error) {
    return handleError(error);
  }
}
