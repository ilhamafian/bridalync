import { createHash } from "crypto";

import { bookingModel } from "@/models/Booking";
import type { PersistedBooking } from "@/schemas/bookingSchema";
import type { Session } from "@/schemas/sessionSchema";
import { getAppUrl } from "@/utils/appUrl";
import { BOOKING_TIMEZONE, toDateKey } from "@/utils/booking/availability";
import { formatRm } from "@/utils/booking/pricing";
import {
  BRIDALYNC_BOOKING_PROPERTY,
  GOOGLE_IMPORT_CONTACT_EMAIL,
} from "@/utils/google/calendar";
import {
  getGoogleCalendarAccessToken,
  invalidateGoogleAccessToken,
} from "@/utils/google/calendarConnection";
import { runAfterResponse } from "@/utils/runAfterResponse";
import { GOOGLE_CALENDAR_EVENTS_SCOPE } from "@/utils/google/oauth";
import { formatLocationAddress } from "@/utils/session";

const CALENDAR_ID = "primary";
const CALENDAR_API = `https://www.googleapis.com/calendar/v3/calendars/${CALENDAR_ID}/events`;

/** Google insert/update sometimes returns 500 backendError or 429. Same budget as the import script. */
const CALENDAR_ATTEMPTS = 4;
const CALENDAR_RETRY_CAP_MS = 8_000;

const SYNCED_STATUSES = new Set<PersistedBooking["status"]>([
  "confirmed",
  "completed",
]);

class GoogleUnauthorizedError extends Error {}

/**
 * Indexes cleared when a booking leaves the calendar. Covers the current sessions
 * plus earlier ones dropped from the booking when the property search misses them.
 */
const REMOVAL_INDEX_SPAN = 12;

/** Google event ids must be base32hex (`a-v`, `0-9`); Mongo ids are hex, so this is stable. */
function eventIdFor(bookingId: string, sessionIndex: number) {
  const normalized = bookingId.trim().toLowerCase();
  const base = /^[0-9a-f]+$/.test(normalized)
    ? normalized
    : createHash("sha1").update(bookingId).digest("hex");
  return `bl${base}s${sessionIndex}`;
}

/** Same id string stored on the event, so cancel/delete can find it again. */
function propertyBookingId(bookingId: string) {
  const normalized = bookingId.trim().toLowerCase();
  return /^[0-9a-f]+$/.test(normalized) ? normalized : bookingId;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryDelayMs(response: Response, attempt: number) {
  const header = response.headers.get("retry-after");
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(seconds * 1000, CALENDAR_RETRY_CAP_MS);
    }
    const at = Date.parse(header);
    if (!Number.isNaN(at)) {
      return Math.min(Math.max(at - Date.now(), 0), CALENDAR_RETRY_CAP_MS);
    }
  }
  return 1000 * (attempt + 1);
}

function isTransientStatus(status: number) {
  return status === 429 || status >= 500;
}

async function googleRequest(
  accessToken: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown
) {
  const payload = body ? JSON.stringify(body) : undefined;
  let lastError: unknown;

  for (let attempt = 0; attempt < CALENDAR_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(`${CALENDAR_API}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(payload ? { "Content-Type": "application/json" } : {}),
        },
        body: payload,
        cache: "no-store",
      });
      if (response.status === 401) throw new GoogleUnauthorizedError();
      if (
        !isTransientStatus(response.status) ||
        attempt === CALENDAR_ATTEMPTS - 1
      ) {
        return response;
      }
      await response.text().catch(() => undefined);
      await sleep(retryDelayMs(response, attempt));
    } catch (error) {
      if (error instanceof GoogleUnauthorizedError) throw error;
      lastError = error;
      if (attempt === CALENDAR_ATTEMPTS - 1) throw error;
      await sleep(1000 * (attempt + 1));
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Google Calendar request failed");
}

async function ensureOk(response: Response, action: string) {
  if (response.ok) return;
  throw new Error(
    `Google Calendar ${action} failed (${response.status}): ${await response.text()}`
  );
}

/** Runs `task` with a valid token, refreshing once if Google rejects the cached one. */
async function withAccessToken(
  userId: string,
  task: (accessToken: string) => Promise<void>
) {
  const accessToken = await getGoogleCalendarAccessToken(
    userId,
    GOOGLE_CALENDAR_EVENTS_SCOPE
  );
  if (!accessToken) return;

  try {
    await task(accessToken);
  } catch (error) {
    if (!(error instanceof GoogleUnauthorizedError)) throw error;
    await invalidateGoogleAccessToken(userId);
    const retryToken = await getGoogleCalendarAccessToken(
      userId,
      GOOGLE_CALENDAR_EVENTS_SCOPE
    );
    if (retryToken) await task(retryToken);
  }
}

function buildEventBody(
  booking: PersistedBooking,
  bookingId: string,
  session: Session,
  sessionIndex: number
) {
  const dateKey = toDateKey(session.date);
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
    booking.contact.email && booking.contact.email !== GOOGLE_IMPORT_CONTACT_EMAIL
      ? booking.contact.email
      : null;
  const description = [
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

  return {
    id: eventIdFor(bookingId, sessionIndex),
    status: "confirmed",
    summary: `${session.name} · ${booking.contact.name}`,
    description,
    ...(session.location
      ? { location: formatLocationAddress(session.location) }
      : {}),
    start: {
      dateTime: `${dateKey}T${session.time_slot.startTime}:00`,
      timeZone: BOOKING_TIMEZONE,
    },
    end: {
      dateTime: `${dateKey}T${session.time_slot.endTime}:00`,
      timeZone: BOOKING_TIMEZONE,
    },
    extendedProperties: {
      private: {
        [BRIDALYNC_BOOKING_PROPERTY]: bookingId,
        bridalyncSessionIndex: String(sessionIndex),
      },
    },
    ...(dashboardUrl
      ? { source: { title: "Bridalync booking", url: dashboardUrl } }
      : {}),
  };
}

async function listBookingEventIds(accessToken: string, bookingId: string) {
  const ids: string[] = [];
  let pageToken: string | undefined;
  const bookingKey = propertyBookingId(bookingId);

  for (let page = 0; page < 5; page += 1) {
    const params = new URLSearchParams({
      privateExtendedProperty: `${BRIDALYNC_BOOKING_PROPERTY}=${bookingKey}`,
      showDeleted: "false",
      maxResults: "100",
      ...(pageToken ? { pageToken } : {}),
    });
    const response = await googleRequest(accessToken, "GET", `?${params}`);
    await ensureOk(response, "list");
    const data = (await response.json()) as {
      items?: Array<{ id?: string }>;
      nextPageToken?: string;
    };
    for (const item of data.items ?? []) {
      if (item.id) ids.push(item.id);
    }
    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }

  return ids;
}

async function upsertEvent(
  accessToken: string,
  body: ReturnType<typeof buildEventBody>
) {
  const path = `/${encodeURIComponent(body.id)}`;
  const updated = await googleRequest(accessToken, "PUT", path, body);
  if (updated.status !== 404) {
    await ensureOk(updated, "update");
    return;
  }

  const created = await googleRequest(accessToken, "POST", "", body);
  if (created.status === 409) {
    // Created concurrently by another sync; overwrite with the latest state.
    await ensureOk(
      await googleRequest(accessToken, "PUT", path, body),
      "update"
    );
    return;
  }
  await ensureOk(created, "insert");
}

async function deleteEvent(accessToken: string, eventId: string) {
  const response = await googleRequest(
    accessToken,
    "DELETE",
    `/${encodeURIComponent(eventId)}`
  );
  if (response.status === 404 || response.status === 410) return;
  await ensureOk(response, "delete");
}

/**
 * Deletes every event for this booking except `keepIds`.
 * Session events use a deterministic id, so a cancel or delete still removes them
 * when the extended-property search returns nothing.
 */
async function deleteUnwantedEvents(
  accessToken: string,
  bookingId: string,
  sessionCount: number,
  keepIds: ReadonlySet<string>
) {
  const wipe = keepIds.size === 0;
  const span = wipe ? Math.max(sessionCount, REMOVAL_INDEX_SPAN) : sessionCount;
  const ids = new Set<string>();
  for (let index = 0; index < span; index += 1) {
    ids.add(eventIdFor(bookingId, index));
  }
  // `eventIdFor(..., 0)` is `bl{booking}s0`; drop the index so `s10` still matches.
  const ownPrefix = eventIdFor(bookingId, 0).slice(0, -1);

  try {
    for (const eventId of await listBookingEventIds(accessToken, bookingId)) {
      if (eventId.startsWith(ownPrefix)) ids.add(eventId);
    }
  } catch (error) {
    if (error instanceof GoogleUnauthorizedError) throw error;
    console.error(
      `[google-calendar-sync] list ${bookingId} failed:`,
      error
    );
  }

  for (const eventId of ids) {
    if (keepIds.has(eventId)) continue;
    try {
      await deleteEvent(accessToken, eventId);
    } catch (error) {
      if (error instanceof GoogleUnauthorizedError) throw error;
      console.error(
        `[google-calendar-sync] delete ${eventId} failed:`,
        error
      );
    }
  }
}

/**
 * Mirrors a booking into the stylist's Google Calendar: one event per session while
 * the booking is confirmed/completed, none otherwise. Safe to call repeatedly.
 */
export async function syncBookingToGoogleCalendar(bookingId: string) {
  const booking = (await bookingModel.findById(bookingId)) as
    | PersistedBooking
    | null;
  if (!booking?.freelancerUserId) return;
  if (
    booking.source === "google_calendar" ||
    booking.source === "apple_calendar"
  ) {
    return;
  }

  const id = String(booking._id);
  const wanted = SYNCED_STATUSES.has(booking.status)
    ? booking.sessions
        .map((session, index) => ({ session, index }))
        .filter(({ session }) => session.status !== "cancelled")
        .map(({ session, index }) => buildEventBody(booking, id, session, index))
    : [];

  await withAccessToken(booking.freelancerUserId, async (accessToken) => {
    const wantedIds = new Set(wanted.map((event) => event.id));
    for (const event of wanted) {
      await upsertEvent(accessToken, event);
    }
    await deleteUnwantedEvents(
      accessToken,
      id,
      booking.sessions.length,
      wantedIds
    );
  });
}

export async function removeBookingFromGoogleCalendar(
  freelancerUserId: string,
  bookingId: string,
  sessionCount: number
) {
  await withAccessToken(freelancerUserId, async (accessToken) => {
    await deleteUnwantedEvents(
      accessToken,
      bookingId,
      sessionCount,
      new Set()
    );
  });
}

/** Backfill after connecting: every confirmed/completed booking with a session from today on. */
export async function syncUpcomingBookingsToGoogleCalendar(
  freelancerUserId: string
) {
  const today = new Date(`${toDateKey(new Date())}T00:00:00+08:00`);
  const bookings = await bookingModel.find({
    freelancerUserId,
    status: { $in: [...SYNCED_STATUSES] },
    source: { $nin: ["google_calendar", "apple_calendar"] },
    "sessions.date": { $gte: today },
  });
  for (const booking of bookings) {
    try {
      await syncBookingToGoogleCalendar(String(booking._id));
    } catch (error) {
      console.error(
        `[google-calendar-sync] backfill ${String(booking._id)} failed:`,
        error
      );
    }
  }
}

/** Google errors never fail the booking request. */
function runInBackground(label: string, task: () => Promise<void>) {
  runAfterResponse(`[google-calendar-sync] ${label}`, task);
}

export function scheduleBookingCalendarSync(bookingId: string) {
  runInBackground(`sync ${bookingId}`, () =>
    syncBookingToGoogleCalendar(bookingId)
  );
}

export function scheduleUpcomingBookingsCalendarSync(freelancerUserId: string) {
  runInBackground(`backfill ${freelancerUserId}`, () =>
    syncUpcomingBookingsToGoogleCalendar(freelancerUserId)
  );
}

export function scheduleBookingCalendarRemoval(
  freelancerUserId: string,
  bookingId: string,
  sessionCount: number
) {
  runInBackground(`remove ${bookingId}`, () =>
    removeBookingFromGoogleCalendar(freelancerUserId, bookingId, sessionCount)
  );
}
