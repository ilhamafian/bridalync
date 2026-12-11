import type { Filter } from "mongodb";

import type { Booking } from "@/schemas/bookingSchema";

/** Unpaid approved bookings expire 24 hours after `requestApprovedAt`. */
export const APPROVED_BOOKING_EXPIRY_MS = 24 * 60 * 60 * 1000;

export type ExpiryCheckBooking = {
  status: string;
  requestApprovedAt?: Date | string | null;
  depositPaidAt?: Date | string | null;
  collectedRm?: number | null;
  depositVerificationStatus?: string | null;
};

function toValidDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Returns the 24-hour expiry deadline for an approved booking, or `null` if `requestApprovedAt` is missing. */
export function getApprovedBookingExpiryDate(
  booking: Pick<ExpiryCheckBooking, "requestApprovedAt">
): Date | null {
  const approvedAt = toValidDate(booking.requestApprovedAt);
  if (!approvedAt) return null;
  return new Date(approvedAt.getTime() + APPROVED_BOOKING_EXPIRY_MS);
}

/** Paid bookings must never expire. */
export function isPaidBooking(
  booking: Pick<
    ExpiryCheckBooking,
    "status" | "depositPaidAt" | "collectedRm" | "depositVerificationStatus"
  >
): boolean {
  if (booking.status === "confirmed" || booking.status === "completed") {
    return true;
  }
  if (toValidDate(booking.depositPaidAt)) {
    return true;
  }
  if (typeof booking.collectedRm === "number" && booking.collectedRm > 0) {
    return true;
  }
  if (booking.depositVerificationStatus === "approved") {
    return true;
  }
  return false;
}

/** A manual transfer receipt awaiting stylist review pauses auto-expiry until reviewed. */
export function hasPendingDepositReceipt(
  booking: Pick<ExpiryCheckBooking, "depositVerificationStatus">
): boolean {
  return booking.depositVerificationStatus === "pending";
}

/**
 * True when the booking is marked `expired` OR is an unpaid approved booking
 * whose 24-hour payment window after `requestApprovedAt` has elapsed.
 */
export function isApprovedBookingExpired(
  booking: ExpiryCheckBooking,
  now: Date = new Date()
): boolean {
  if (booking.status === "expired") return true;
  if (booking.status !== "pending") return false;
  if (isPaidBooking(booking)) return false;
  if (hasPendingDepositReceipt(booking)) return false;

  const expiryDate = getApprovedBookingExpiryDate(booking);
  if (!expiryDate) return false;

  return now.getTime() >= expiryDate.getTime();
}

/**
 * MongoDB filter matching `pending` approved bookings that are overdue for expiry.
 * Shared by the cron job, atomic expiry helper, and migration script.
 */
export function buildOverdueApprovedBookingFilter(
  now: Date = new Date()
): Filter<Booking> {
  const cutoff = new Date(now.getTime() - APPROVED_BOOKING_EXPIRY_MS);
  return {
    status: "pending",
    requestApprovedAt: { $lte: cutoff },
    depositPaidAt: { $exists: false },
    depositVerificationStatus: { $nin: ["pending", "approved"] },
    $or: [
      { collectedRm: { $exists: false } },
      { collectedRm: null as never },
      { collectedRm: { $lte: 0 } },
    ],
  };
}

/**
 * MongoDB filter for bookings that actively hold a slot.
 * Excludes `expired` bookings AND any `pending` approved booking past its 24h
 * `requestApprovedAt` deadline even if the background cron job hasn't run yet.
 */
export function buildActiveSlotHoldingFilter(
  now: Date = new Date()
): Filter<Booking> {
  const cutoff = new Date(now.getTime() - APPROVED_BOOKING_EXPIRY_MS);
  return {
    $or: [
      { status: { $in: ["confirmed", "completed"] } },
      {
        status: "pending",
        $or: [
          { requestApprovedAt: { $exists: false } },
          { requestApprovedAt: null as never },
          { requestApprovedAt: { $gt: cutoff } },
          { depositVerificationStatus: "pending" },
          { depositVerificationStatus: "approved" },
          { depositPaidAt: { $exists: true } },
          { collectedRm: { $gt: 0 } },
        ],
      },
    ],
  };
}
