import { bookingModel } from "@/models/Booking";
import type { BlockedSlot } from "@/schemas/blockedSlotSchema";
import {
  getOccupiedSlotsFromBookings,
  type PublicBookedSlot,
} from "@/utils/booking/availability";
import { buildActiveSlotHoldingFilter } from "@/utils/booking/expiry";

export {
  assertSessionsAvailable,
  listSessionStarts,
  publicScheduleErrorMessage,
  ScheduleRejectedError,
  withScheduleTransaction,
  type PublicStart,
  type ScheduleSessionInput,
} from "@/utils/booking/schedule.server";

export function toPublicBlockedSlot(
  slot: Pick<BlockedSlot, "date" | "startTime" | "endTime">
): PublicBookedSlot {
  return { date: slot.date, startTime: slot.startTime, endTime: slot.endTime };
}

export async function getOccupiedSlotsForFreelancer(
  freelancerUserId: string
): Promise<PublicBookedSlot[]> {
  return getOccupiedSlotsFromBookings(
    await bookingModel.find({
      freelancerUserId,
      ...buildActiveSlotHoldingFilter(),
    })
  );
}
