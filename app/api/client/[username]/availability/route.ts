import { NextRequest } from "next/server";

import { SettingModel } from "@/models/Setting";
import { UserModel } from "@/models/User";
import { toIdString } from "@/schemas/objectId";
import { createResponse, handleError } from "@/utils/apiHelper";
import {
  availabilityRequestSchema,
  listEventStarts,
} from "@/utils/booking/publicAvailability.server";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ username: string }> }
) {
  try {
    const { username } = await params;
    const user = await new UserModel().findByUsername(username);
    const userId = user?._id ? toIdString(user._id) : "";
    if (!userId) return createResponse({ error: "User not found" }, 404);

    const parsed = availabilityRequestSchema.safeParse(await req.json());
    if (!parsed.success) {
      return createResponse({ error: "Check the date and try again." }, 400);
    }
    const settings = await new SettingModel().findSettingsByUserId(userId);
    const startedAt = performance.now();
    const result = await listEventStarts(userId, parsed.data, {
      travelPolicy: settings?.booking_requests ? "warn" : "hide",
      applyTravelBuffers: true,
    });
    const durationMs = Math.round(performance.now() - startedAt);
    if (!result) return createResponse({ error: "Event not found" }, 404);
    if ("unavailable" in result) {
      return createResponse(
        { error: "This stylist books by time slot." },
        400
      );
    }
    const response = createResponse(result);
    response.headers.set("Server-Timing", `availability;dur=${durationMs}`);
    return response;
  } catch (error) {
    return handleError(error);
  }
}
