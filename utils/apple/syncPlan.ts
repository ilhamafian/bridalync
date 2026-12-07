import { bookingModel } from "@/models/Booking";
import type { PersistedBooking } from "@/schemas/bookingSchema";
import type { Session } from "@/schemas/sessionSchema";
import { getAppUrl } from "@/utils/appUrl";
import { appleCalendarWindow } from "@/utils/apple/window";
import type { AppleCalendarSyncEvent } from "@/utils/apple/types";
import { toDateKey } from "@/utils/booking/availability";
import { formatRm } from "@/utils/booking/pricing";
import { GOOGLE_IMPORT_CONTACT_EMAIL } from "@/utils/google/calendar";
import { formatLocationAddress } from "@/utils/session";

const SYNCED_STATUSES = new Set<PersistedBooking["status"]>([
  "confirmed",
  "completed",
]);

export function appleEventUrl(bookingId: string, sessionIndex: number) {
  return `bridalync://bookings/${bookingId}/${sessionIndex}`;
}

export function appleEventKey(bookingId: string, sessionIndex: number) {
  return `${bookingId}/${sessionIndex}`;
}

function sessionInstant(dateKey: string, time: string) {
  const date = new Date(`${dateKey}T${time}:00+08:00`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function sessionNotes(
  booking: PersistedBooking,
  bookingId: string,
  session: Session
) {
  let dashboardUrl: string | null = null;
  try {
    dashboardUrl = `${getAppUrl()}/dashboard/bookings/${bookingId}`;
  } catch {
    dashboardUrl = null;
  }

  const phone = booking.contact.mobile
    ? `${booking.contact.country_code ?? ""} ${booking.contact.mobile}`.trim()
    : null;
  const email =
    booking.contact.email &&
    booking.contact.email !== GOOGLE_IMPORT_CONTACT_EMAIL
      ? booking.contact.email
      : null;

  return [
    `Client: ${booking.contact.name}`,
    phone ? `Phone: ${phone}` : null,
    email ? `Email: ${email}` : null,
    `Package: ${booking.packageNames}`,
    session.styleName ? `Style: ${session.styleName}` : null,
    session.ready_by ? `Ready by: ${session.ready_by}` : null,
    (session.slot_count ?? 1) > 1 ? `${session.slot_count} slots` : null,
    `Total: ${formatRm(booking.invoice.totalRm)}${
      booking.invoice.balanceRm > 0
        ? ` (balance ${formatRm(booking.invoice.balanceRm)})`
        : ""
    }`,
    dashboardUrl ? `\n${dashboardUrl}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Confirmed and completed sessions from today on, matching what Google Calendar
 * receives. Imported calendar bookings are left out so they are not copied back.
 */
export async function buildAppleCalendarSyncPlan(freelancerUserId: string) {
  const { start, end, todayKey } = appleCalendarWindow();
  const today = new Date(`${todayKey}T00:00:00+08:00`);
  const bookings = await bookingModel.find({
    freelancerUserId,
    status: { $in: [...SYNCED_STATUSES] },
    source: { $nin: ["google_calendar", "apple_calendar"] },
    "sessions.date": { $gte: today },
  });

  const events: AppleCalendarSyncEvent[] = [];

  for (const booking of bookings) {
    if (
      booking.source === "google_calendar" ||
      booking.source === "apple_calendar"
    ) {
      continue;
    }
    if (!SYNCED_STATUSES.has(booking.status)) continue;

    const bookingId = String(booking._id);
    booking.sessions.forEach((session, index) => {
      if (session.status === "cancelled") return;
      const dateKey = toDateKey(session.date);
      if (!dateKey || dateKey < todayKey) return;
      const startIso = sessionInstant(dateKey, session.time_slot.startTime);
      const endIso = sessionInstant(dateKey, session.time_slot.endTime);
      if (!startIso || !endIso) return;

      const location = session.location?.formattedAddress
        ? formatLocationAddress(session.location)
        : "";

      events.push({
        key: appleEventKey(bookingId, index),
        title: `${session.name} · ${booking.contact.name}`,
        notes: sessionNotes(booking, bookingId, session),
        ...(location ? { location } : {}),
        start: startIso,
        end: endIso,
        url: appleEventUrl(bookingId, index),
      });
    });
  }

  return { events, rangeStart: start, rangeEnd: end };
}
