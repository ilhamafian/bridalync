import type { ClientSession } from "mongodb";

import { getMongoClient } from "@/lib/mongodb";
import { blockedDateModel } from "@/models/BlockedDate";
import { blockedSlotModel } from "@/models/BlockedSlot";
import { bookingModel } from "@/models/Booking";
import { SettingModel } from "@/models/Setting";
import type { BlockedSlot } from "@/schemas/blockedSlotSchema";
import {
  getOccupiedSlotsFromBookings,
  isSessionSlotTaken,
  toDateKey,
  type PublicBookedSlot,
} from "@/utils/booking/availability";
import {
  getEffectiveBookingUntil,
  isPastBookingWindow,
} from "@/utils/booking/bookingWindow";
import {
  buildBlockedDateSet,
  isDateBlocked,
} from "@/utils/booking/blockedDates";
import { buildActiveSlotHoldingFilter } from "@/utils/booking/expiry";
import { getSlotIndexRange } from "@/utils/booking/slots";
import { getTravelBufferDateKeys } from "@/utils/booking/travelBuffer";
import { formatDate } from "@/utils/utils";

export class ScheduleRejectedError extends Error {
  readonly reason?: string;
  constructor(message: string, reason?: string) {
    super(message);
    this.name = "ScheduleRejectedError";
    this.reason = reason;
  }
}

export function publicScheduleErrorMessage(error: ScheduleRejectedError): string {
  return error.message;
}

export type ScheduleSessionInput = {
  date: Date | string;
  time_slot: { startTime: string; endTime: string };
  location?: unknown;
};

/**
 * Check availability and insert in one transaction when the server supports it.
 * Standalone MongoDB falls back to the same work without a transaction.
 */
export async function withScheduleTransaction<T>(
  fn: (session: ClientSession | undefined) => Promise<T>
): Promise<T> {
  const client = await getMongoClient();
  const mongoSession = client.startSession();
  try {
    let result!: T;
    await mongoSession.withTransaction(async () => {
      result = await fn(mongoSession);
    });
    return result;
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error
        ? (error as { code?: number }).code
        : undefined;
    const message = error instanceof Error ? error.message : "";
    if (
      code === 20 ||
      code === 303 ||
      /transaction numbers are only allowed/i.test(message)
    ) {
      return fn(undefined);
    }
    throw error;
  } finally {
    await mongoSession.endSession();
  }
}

/** Listed time slots: overlap with bookings, blocked slots, blocked dates, and travel days. */
export async function assertSessionsAvailable(
  freelancerUserId: string,
  sessions: ScheduleSessionInput[],
  options?: {
    /** The span must line up with the stylist's listed time slots. */
    requireListedSlots?: boolean;
    applyTravelBuffers?: boolean;
    excludeBookingId?: string;
  }
): Promise<void> {
  const sessionDateKeys = sessions
    .map((session) => toDateKey(session.date))
    .filter(Boolean);
  const [holdingBookings, blockedDocs, blockedSlotDocs, settings] =
    await Promise.all([
      bookingModel.find({
        freelancerUserId,
        ...buildActiveSlotHoldingFilter(),
      }),
      blockedDateModel.findByUserIdAndDates(freelancerUserId, sessionDateKeys),
      blockedSlotModel.findByUserIdAndDates(freelancerUserId, sessionDateKeys),
      new SettingModel().findSettingsByUserId(freelancerUserId),
    ]);
  const otherBookings = options?.excludeBookingId
    ? holdingBookings.filter(
        (booking) => String(booking._id) !== options.excludeBookingId
      )
    : holdingBookings;
  const occupied = [
    ...getOccupiedSlotsFromBookings(otherBookings),
    ...blockedSlotDocs.map((slot) => ({
      date: slot.date,
      startTime: slot.startTime,
      endTime: slot.endTime,
    })),
  ];
  const blockedKeys = buildBlockedDateSet(blockedDocs.map((doc) => doc.date));
  const bufferKeys = options?.applyTravelBuffers
    ? getTravelBufferDateKeys(
        otherBookings,
        settings?.travel.travel_buffer_regions
      )
    : new Set<string>();
  const bookingUntil = getEffectiveBookingUntil(settings);

  for (const session of sessions) {
    if (
      options?.requireListedSlots &&
      !getSlotIndexRange(session.time_slot, settings?.time_slots ?? [])
    ) {
      throw new ScheduleRejectedError(
        `${session.time_slot.startTime} – ${session.time_slot.endTime} isn't an available time slot.`
      );
    }
    if (isPastBookingWindow(session.date, bookingUntil)) {
      throw new ScheduleRejectedError(
        `${formatDate(session.date)} is outside the open booking period.`
      );
    }
    if (
      isDateBlocked(session.date, blockedKeys) ||
      bufferKeys.has(toDateKey(session.date))
    ) {
      throw new ScheduleRejectedError(
        `${formatDate(session.date)} is blocked and unavailable for booking.`,
        "blocked_date"
      );
    }
    if (isSessionSlotTaken(session, occupied)) {
      throw new ScheduleRejectedError(
        `The ${session.time_slot.startTime} – ${session.time_slot.endTime} slot on ${formatDate(session.date)} is no longer available.`,
        "overlap"
      );
    }
  }
}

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
