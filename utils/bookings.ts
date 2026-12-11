import { ObjectId } from "mongodb";

import { bookingModel } from "@/models/Booking";
import { SettingModel } from "@/models/Setting";
import { UserModel } from "@/models/User";
import {
  bookingSchema,
  type Booking,
  type PersistedBooking,
} from "@/schemas/bookingSchema";
import { bookingSessionsOverlap } from "@/utils/booking/availability";
import {
  isApprovedBookingExpired,
} from "@/utils/booking/expiry";
import { awaitsClientPayment } from "@/utils/booking/paymentLink";
import { resolveSessionRegions } from "@/utils/booking/region.server";
import { showsMorningCallPrice } from "@/utils/booking/morningCall";
import { showsTravelFee } from "@/utils/booking/travelFee";
import {
  getCollectedRm,
  getPlatformFeeCollectedRm,
  platformFeeOnBalanceCharge,
} from "@/utils/booking/clientEdits";
import { applyPaymentOption, roundSen } from "@/utils/booking/pricing";
import { sendBalancePaymentReceivedEmail } from "@/utils/email/balance-payment-received";
import { sendBookingPaymentConfirmationEmail } from "@/utils/email/booking-confirmation";
import {
  scheduleBookingCalendarRemoval,
  scheduleBookingCalendarSync,
} from "@/utils/google/syncBookingCalendar";
import {
  notifyBalancePaymentReceived,
  notifyBookingConfirmed,
} from "@/utils/push/bookingNotifications";
import { runAfterResponse } from "@/utils/runAfterResponse";

export async function getBookingById(
  id: string
): Promise<PersistedBooking | null> {
  if (!ObjectId.isValid(id)) return null;

  const doc = await bookingModel.findById(id);
  if (!doc) return null;

  return doc as PersistedBooking;
}

const bookingStatusUpdateSchema = bookingSchema.pick({ status: true });
const bookingPaymentUpdateSchema = bookingSchema.pick({
  status: true,
  stripePaymentIntentId: true,
  depositVerificationStatus: true,
  depositPaidAt: true,
});

const bookingBalanceUpdateSchema = bookingSchema.pick({
  paymentOption: true,
  invoice: true,
  stripePaymentIntentId: true,
  balanceVerificationStatus: true,
  balancePaidAt: true,
  balancePaidRm: true,
  collectedRm: true,
  platformFeeCollectedRm: true,
});

export async function updateBookingStatus(
  id: string,
  status: Booking["status"]
) {
  if (!ObjectId.isValid(id)) return null;

  await bookingModel.update(id, { status }, bookingStatusUpdateSchema);
  scheduleBookingCalendarSync(id);
  return getBookingById(id);
}

export async function confirmBookingPayment(
  bookingId: string,
  paymentIntentId?: string | null,
  /** Approved booking requests pick deposit/full when paying; "full" settles the invoice here. */
  options?: { paymentOption?: "deposit" | "full" }
) {
  if (!ObjectId.isValid(bookingId)) return null;

  const existing = await getBookingById(bookingId);
  if (!existing) return null;
  if (existing.status === "confirmed") return existing;

  if (options?.paymentOption === "full" && existing.paymentOption !== "full") {
    await bookingModel.update(
      bookingId,
      {
        paymentOption: "full",
        invoice: applyPaymentOption(existing.invoice, "full"),
      },
      bookingSchema.pick({ paymentOption: true, invoice: true })
    );
  }

  await bookingModel.update(
    bookingId,
    {
      status: "confirmed",
      depositPaidAt: new Date(),
      ...(existing.paymentChannel === "manual_transfer"
        ? { depositVerificationStatus: "approved" as const }
        : {}),
      ...(paymentIntentId ? { stripePaymentIntentId: paymentIntentId } : {}),
    },
    bookingPaymentUpdateSchema
  );
  scheduleBookingCalendarSync(bookingId);

  const booking = await getBookingById(bookingId);
  if (booking?.freelancerUserId && booking.invoice.depositRm > 0) {
    await new UserModel().recordDeferredEarning(
      booking.freelancerUserId,
      booking.invoice.depositRm
    );
  }

  if (booking) {
    runAfterResponse("Booking confirmed push", () =>
      notifyBookingConfirmed(booking)
    );
    runAfterResponse("Booking confirmation email", async () => {
      const freelancer = booking.freelancerUserId
        ? await new UserModel().findById(booking.freelancerUserId)
        : null;
      const settings = booking.freelancerUserId
        ? await new SettingModel().findSettingsByUserId(
            booking.freelancerUserId
          )
        : null;

      await sendBookingPaymentConfirmationEmail(booking, {
        freelancerName: freelancer?.name ?? null,
        freelancer: {
          username:
            freelancer?.username?.trim() || booking.freelancerUsername,
          email: freelancer?.email ?? null,
          mobile: freelancer?.mobile ?? null,
          country_code: freelancer?.country_code ?? null,
        },
        invoiceSettings: settings?.invoice ?? null,
        paymentSettings: settings?.payment ?? null,
        showMorningCallPrice: showsMorningCallPrice(settings?.morning_call),
        showTravelFee: showsTravelFee(settings?.travel),
      });
    });
  }

  return booking;
}

export async function confirmBookingBalancePayment(
  bookingId: string,
  paymentIntentId?: string | null
) {
  if (!ObjectId.isValid(bookingId)) return null;

  const existing = await getBookingById(bookingId);
  if (!existing) return null;

  if (
    existing.paymentOption === "full" ||
    existing.invoice.balanceRm <= 0
  ) {
    return existing;
  }

  const settledInvoice = {
    ...existing.invoice,
    depositRm: existing.invoice.totalRm,
    balanceRm: 0,
  };

  await bookingModel.update(
    bookingId,
    {
      paymentOption: "full",
      invoice: settledInvoice,
      balancePaidAt: new Date(),
      balancePaidRm: existing.invoice.balanceRm,
      collectedRm: roundSen(
        getCollectedRm(existing) + existing.invoice.balanceRm
      ),
      platformFeeCollectedRm: roundSen(
        getPlatformFeeCollectedRm(existing) + platformFeeOnBalanceCharge(existing)
      ),
      ...(existing.balanceVerificationStatus === "pending"
        ? { balanceVerificationStatus: "approved" as const }
        : {}),
      ...(paymentIntentId ? { stripePaymentIntentId: paymentIntentId } : {}),
    },
    bookingBalanceUpdateSchema
  );
  scheduleBookingCalendarSync(bookingId);

  const booking = await getBookingById(bookingId);
  if (booking?.freelancerUserId && existing.invoice.balanceRm > 0) {
    await new UserModel().recordDeferredEarning(
      booking.freelancerUserId,
      existing.invoice.balanceRm
    );
  }

  if (booking) {
    runAfterResponse("Balance received push", () =>
      notifyBalancePaymentReceived(booking, existing.invoice.balanceRm)
    );
    runAfterResponse("Balance received email", async () => {
      const freelancer = booking.freelancerUserId
        ? await new UserModel().findById(booking.freelancerUserId)
        : null;
      await sendBalancePaymentReceivedEmail(booking, freelancer?.name ?? null);
    });
  }

  return booking;
}

export async function expireBookingIfNeeded(
  bookingId: string,
  now: Date = new Date()
) {
  if (!ObjectId.isValid(bookingId)) return false;
  return bookingModel.expireOverdueBooking(bookingId, now);
}

export async function rejectManualDepositPayment(bookingId: string) {
  if (!ObjectId.isValid(bookingId)) return null;

  const existing = await getBookingById(bookingId);
  const expiredAfterReject =
    existing != null &&
    isApprovedBookingExpired({
      ...existing,
      depositVerificationStatus: "rejected",
    });
  const nextStatus = expiredAfterReject
    ? "expired"
    : existing && awaitsClientPayment(existing)
      ? "pending"
      : "failed";

  await bookingModel.update(
    bookingId,
    {
      // Approved requests / payment links stay payable unless past their 24h expiry.
      status: nextStatus,
      depositVerificationStatus: "rejected",
    },
    bookingSchema.pick({
      status: true,
      depositVerificationStatus: true,
    })
  );

  return getBookingById(bookingId);
}

export async function rejectManualBalancePayment(bookingId: string) {
  if (!ObjectId.isValid(bookingId)) return null;

  await bookingModel.update(
    bookingId,
    {
      balanceVerificationStatus: "rejected",
    },
    bookingSchema.pick({
      balanceVerificationStatus: true,
    })
  );

  return getBookingById(bookingId);
}

/** Null when the request was already answered (e.g. a retried request got there first). */
export async function approveBookingRequest(bookingId: string) {
  if (!ObjectId.isValid(bookingId)) return null;

  const changed = await bookingModel.updateIfStatus(
    bookingId,
    "requested",
    { status: "pending", requestApprovedAt: new Date() },
    bookingSchema.pick({ status: true, requestApprovedAt: true })
  );
  return changed ? getBookingById(bookingId) : null;
}

/** Looks up and stores the venue state of sessions that don't have one yet (e.g. booked before travel buffers). */
export async function ensureSessionRegions(booking: PersistedBooking) {
  const missing = booking.sessions
    .map((session, index) => ({ session, index }))
    .filter(({ session }) => session.location && session.region === undefined);
  if (missing.length === 0) return;

  const regions = await resolveSessionRegions(
    missing.map(({ session, index }) => ({
      client_key: String(index),
      location: session.location,
    }))
  );
  const regionsByIndex = new Map(
    missing.map(({ index }) => [index, regions[String(index)] ?? null] as const)
  );
  await bookingModel.setSessionRegions(String(booking._id), regionsByIndex);
  for (const [index, region] of regionsByIndex) {
    booking.sessions[index].region = region;
  }
}

/**
 * Other open requests sharing a slot with `booking` (declined when it's approved). Travel-day clashes are only warned
 * about on the dashboard, never declined.
 */
export async function findOverlappingBookingRequests(
  booking: PersistedBooking
): Promise<PersistedBooking[]> {
  if (!booking.freelancerUserId) return [];

  const requests = (await bookingModel.find({
    freelancerUserId: booking.freelancerUserId,
    status: "requested",
  })) as PersistedBooking[];

  return requests.filter(
    (request) =>
      String(request._id) !== String(booking._id) &&
      bookingSessionsOverlap(request, booking)
  );
}

/** Null when the request was already answered (e.g. a retried request got there first). */
export async function declineBookingRequest(bookingId: string) {
  if (!ObjectId.isValid(bookingId)) return null;

  const changed = await bookingModel.updateIfStatus(
    bookingId,
    "requested",
    { status: "cancelled", requestDeclinedAt: new Date() },
    bookingSchema.pick({ status: true, requestDeclinedAt: true })
  );
  return changed ? getBookingById(bookingId) : null;
}

/** Receipt for an approved booking request (bookings paid at creation attach theirs in `POST /api/bookings`). */
export async function attachManualDepositReceipt(
  bookingId: string,
  receiptUrl: string,
  paymentOption: "deposit" | "full"
) {
  if (!ObjectId.isValid(bookingId)) return null;

  const attached = await bookingModel.attachManualDepositReceiptIfPayable(
    bookingId,
    {
      paymentChannel: "manual_transfer",
      depositReceiptUrl: receiptUrl,
      depositVerificationStatus: "pending",
      requestPaymentOption: paymentOption,
    },
    bookingSchema.pick({
      paymentChannel: true,
      depositReceiptUrl: true,
      depositVerificationStatus: true,
      requestPaymentOption: true,
    })
  );

  if (!attached) return null;
  return getBookingById(bookingId);
}

export async function attachManualBalanceReceipt(
  bookingId: string,
  receiptUrl: string
) {
  if (!ObjectId.isValid(bookingId)) return null;

  await bookingModel.update(
    bookingId,
    {
      // The receipt is a bank transfer even when the booking never stored a channel
      // (schedule imports, and payments recorded outside Bridalync).
      paymentChannel: "manual_transfer",
      balanceReceiptUrl: receiptUrl,
      balanceVerificationStatus: "pending",
    },
    bookingSchema.pick({
      paymentChannel: true,
      balanceReceiptUrl: true,
      balanceVerificationStatus: true,
    })
  );

  return getBookingById(bookingId);
}

export async function markBookingPaymentFailed(bookingId: string) {
  if (!ObjectId.isValid(bookingId)) return null;

  const existing = await getBookingById(bookingId);
  // Approved requests / payment links keep their slot when a checkout expires or fails; the client can pay again.
  if (existing && awaitsClientPayment(existing)) {
    return existing;
  }

  await bookingModel.update(
    bookingId,
    { status: "failed" },
    bookingStatusUpdateSchema
  );

  return getBookingById(bookingId);
}

const bookingDashboardFieldsSchema = bookingSchema.pick({
  contact: true,
  pax: true,
  party: true,
  clientDetails: true,
  packageIds: true,
  serviceRole: true,
  packageNames: true,
  customEvent: true,
  customAddOns: true,
  dayMode: true,
  scheduleWarnings: true,
  addOnIds: true,
  sessions: true,
  invoice: true,
  paymentOption: true,
  status: true,
  remarks: true,
  depositPaidAt: true,
  balancePaidAt: true,
  balancePaidRm: true,
});

export async function updateDashboardBooking(
  id: string,
  data: Partial<Booking>,
  options?: { unset?: (keyof Booking)[] }
) {
  if (!ObjectId.isValid(id)) return null;

  await bookingModel.updateSetUnset(
    id,
    data,
    options?.unset ?? [],
    bookingDashboardFieldsSchema.partial()
  );
  scheduleBookingCalendarSync(id);
  return getBookingById(id);
}

export async function deleteBooking(id: string) {
  if (!ObjectId.isValid(id)) return false;
  const existing = await getBookingById(id);
  await bookingModel.delete(id);
  if (existing?.freelancerUserId && existing.source !== "google_calendar") {
    scheduleBookingCalendarRemoval(
      existing.freelancerUserId,
      id,
      existing.sessions?.length ?? 0
    );
  }
  return true;
}
