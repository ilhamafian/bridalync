import { bookingModel } from "@/models/Booking";
import type { BlockedSlot } from "@/schemas/blockedSlotSchema";
import type { Booking } from "@/schemas/bookingSchema";
import {
  getOccupiedSlotsFromBookings,
  SLOT_HOLDING_STATUSES,
  type PublicBookedSlot,
} from "@/utils/booking/availability";

export {
  assertSessionsAvailable,
  listSessionStarts,
  publicScheduleErrorMessage,
  ScheduleRejectedError,
  withScheduleTransaction,
  type PublicStart,
  type ScheduleSessionInput,
} from "@/utils/booking/schedule.server";

const BLOCKING_BOOKING_STATUSES: Booking["status"][] = SLOT_HOLDING_STATUSES;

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
      status: { $in: BLOCKING_BOOKING_STATUSES },
    })
  );
}
