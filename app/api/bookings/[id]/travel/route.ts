import { toIdString } from "@/schemas/objectId";
import { isOnboardingComplete } from "@/schemas/userSchema";
import { createResponse, handleError } from "@/utils/apiHelper";
import { getSessionUser } from "@/utils/auth/session";
import { getSchedulingMode } from "@/utils/booking/schedulingMode";
import { bookingModel } from "@/models/Booking";
import { estimateBookingTravel } from "@/utils/booking/schedule.server";
import { getBookingById } from "@/utils/bookings";

/** Drive time and arrival for each session, so a stylist can review a request. */
export async function GET(
  _req: Request,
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
    const booking = await getBookingById(id);
    if (!booking || booking.freelancerUserId !== userId) {
      return createResponse({ error: "Booking not found" }, 404);
    }
    if (getSchedulingMode(user) !== "dynamic") {
      return createResponse({ sessions: [] });
    }

    const review = await estimateBookingTravel(
      userId,
      id,
      booking.sessions,
      booking.travelReview
    );
    if (review.store) {
      try {
        await bookingModel.setTravelReview(id, {
          key: review.key,
          sessions: review.sessions,
        });
      } catch (error) {
        console.error("Travel review save failed:", error);
      }
    }
    return createResponse({ sessions: review.sessions });
  } catch (error) {
    return handleError(error);
  }
}
