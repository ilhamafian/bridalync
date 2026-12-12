import type { Address } from "@/schemas/addressSchema";
import type { Booking } from "@/schemas/bookingSchema";
import type { SerializedBooking } from "@/utils/booking/serializeBooking";
import { isNavigableLocation } from "@/utils/maps";

export type ScheduleStatus = "upcoming" | "in_progress" | "completed";

export type ScheduleLocation = {
  formattedAddress: string;
  displayName?: string;
  addressComponents?: Address["addressComponents"];
  lat: number;
  lng: number;
  placeId: string;
  navigable: boolean;
};

export type ScheduleItem = {
  bookingId: string;
  /** Index in `booking.sessions`, so travel estimates can be matched. */
  sessionIndex: number;
  clientName: string;
  /** Headcount when more than one person shares the booking. */
  pax?: number;
  packageName: string;
  /** Set when the account offers more than one service. */
  serviceRole?: Booking["serviceRole"];
  sessionName: string;
  date: string;
  startTime: string;
  endTime: string;
  /** When the client needs to be done (HH:mm), if they gave one. */
  readyBy?: string;
  scheduleStatus: ScheduleStatus;
  bookingStatus: Booking["status"];
  location: ScheduleLocation | null;
  startsAtMs: number;
  endsAtMs: number;
  clientCountryCode?: string;
  clientMobile?: string;
};

export type CompletedScheduleItem = ScheduleItem & {
  /** WhatsApp link with a pre-filled thank-you message and review link. */
  leaveReviewUrl: string | null;
};

export type ChecklistItem = {
  id: string;
  label: string;
  done: boolean;
  href: string;
};

export type DashboardStats = {
  today: number;
  thisWeek: number;
  thisMonth: number;
};

function startOfDay(date: Date) {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function endOfDay(date: Date) {
  const next = new Date(date);
  next.setHours(23, 59, 59, 999);
  return next;
}

function parseHhMm(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
    return { hours: 0, minutes: 0 };
  }
  return { hours, minutes };
}

function combineDateAndTime(dateValue: string | Date, time: string) {
  const base =
    dateValue instanceof Date ? new Date(dateValue) : new Date(dateValue);
  const { hours, minutes } = parseHhMm(time);
  base.setHours(hours, minutes, 0, 0);
  return base;
}

function isSameLocalDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function getGreeting(now = new Date()) {
  const hour = now.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export function getFirstName(name: string | undefined | null) {
  const trimmed = name?.trim();
  if (!trimmed) return "there";
  return trimmed.split(/\s+/)[0] ?? "there";
}

export function getWeekRange(now = new Date()) {
  const start = startOfDay(now);
  const day = start.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  start.setDate(start.getDate() + mondayOffset);
  const end = endOfDay(new Date(start));
  end.setDate(start.getDate() + 6);
  return { start, end };
}

export function getMonthRange(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  start.setHours(0, 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  end.setHours(23, 59, 59, 999);
  return { start, end };
}

function toScheduleLocation(
  location: Address | undefined | null
): ScheduleLocation | null {
  if (!location) return null;
  return {
    formattedAddress: location.formattedAddress,
    ...(location.displayName ? { displayName: location.displayName } : {}),
    ...(location.addressComponents
      ? { addressComponents: location.addressComponents }
      : {}),
    lat: location.location.lat,
    lng: location.location.lng,
    placeId: location.placeId,
    navigable: isNavigableLocation(location),
  };
}

export function getScheduleStatus(input: {
  now: Date;
  startsAt: Date;
  endsAt: Date;
  bookingStatus: Booking["status"];
  sessionStatus: Booking["sessions"][number]["status"];
}): ScheduleStatus {
  if (
    input.bookingStatus === "completed" ||
    input.sessionStatus === "completed"
  ) {
    return "completed";
  }
  if (input.now.getTime() < input.startsAt.getTime()) return "upcoming";
  if (input.now.getTime() <= input.endsAt.getTime()) return "in_progress";
  return "completed";
}

/**
 * Bookings Home places on the schedule. Cancelled, failed, enquiries, open
 * requests, and deposits still waiting on a receipt are left out.
 */
function isOnHomeSchedule(booking: SerializedBooking) {
  return !(
    booking.status === "cancelled" ||
    booking.status === "failed" ||
    booking.status === "enquiry" ||
    booking.status === "requested" ||
    (booking.status === "pending" &&
      booking.depositVerificationStatus === "pending")
  );
}

/**
 * Work is finished when the booking is stored as completed, or when every
 * remaining session has ended. Past confirmed bookings (including calendar
 * imports, which stay `confirmed`) count; a later session keeps it open.
 */
export function isBookingFinished(
  booking: SerializedBooking,
  now = new Date()
) {
  if (booking.status === "completed") return true;
  if (!isOnHomeSchedule(booking)) return false;

  const activeSessions = booking.sessions.filter(
    (session) => session.status !== "cancelled"
  );
  if (activeSessions.length === 0) return false;

  return activeSessions.every((session) => {
    if (session.status === "completed") return true;
    const endsAt = combineDateAndTime(session.date, session.time_slot.endTime);
    return now.getTime() > endsAt.getTime();
  });
}

export function flattenScheduleItems(
  bookings: SerializedBooking[],
  now = new Date()
): ScheduleItem[] {
  const items: ScheduleItem[] = [];

  for (const booking of bookings) {
    if (!isOnHomeSchedule(booking)) continue;

    booking.sessions.forEach((session, sessionIndex) => {
      if (session.status === "cancelled") return;

      const startsAt = combineDateAndTime(session.date, session.time_slot.startTime);
      const endsAt = combineDateAndTime(session.date, session.time_slot.endTime);

      items.push({
        bookingId: booking._id,
        sessionIndex,
        clientName: booking.contact.name,
        ...(booking.pax && booking.pax > 1 ? { pax: booking.pax } : {}),
        packageName: booking.packageNames,
        ...(booking.serviceRole ? { serviceRole: booking.serviceRole } : {}),
        sessionName: session.name,
        date: session.date,
        startTime: session.time_slot.startTime,
        endTime: session.time_slot.endTime,
        ...(session.ready_by ? { readyBy: session.ready_by } : {}),
        scheduleStatus: getScheduleStatus({
          now,
          startsAt,
          endsAt,
          bookingStatus: booking.status,
          sessionStatus: session.status,
        }),
        bookingStatus: booking.status,
        location: toScheduleLocation(session.location),
        startsAtMs: startsAt.getTime(),
        endsAtMs: endsAt.getTime(),
        clientCountryCode: booking.contact.country_code,
        clientMobile: booking.contact.mobile,
      });
    });
  }

  return items.sort((a, b) => a.startsAtMs - b.startsAtMs);
}

export type ScheduleDay = {
  /** Local calendar day, `yyyy-MM-dd`. */
  dateKey: string;
  items: ScheduleItem[];
};

/** Home shows today and the three days after it. */
export const SCHEDULE_DAYS_AHEAD = 4;

/**
 * Sessions grouped by day for today and the next days (`SCHEDULE_DAYS_AHEAD`
 * in total). Days without sessions are left out. Today keeps its finished
 * sessions so the whole day stays visible.
 */
export function getScheduleDays(
  items: ScheduleItem[],
  now = new Date(),
  days = SCHEDULE_DAYS_AHEAD
): ScheduleDay[] {
  const result: ScheduleDay[] = [];

  for (let offset = 0; offset < days; offset += 1) {
    const day = startOfDay(now);
    day.setDate(day.getDate() + offset);

    const dayItems = items.filter((item) =>
      isSameLocalDay(new Date(item.date), day)
    );
    if (dayItems.length === 0) continue;

    const dateKey = [
      day.getFullYear(),
      String(day.getMonth() + 1).padStart(2, "0"),
      String(day.getDate()).padStart(2, "0"),
    ].join("-");
    result.push({ dateKey, items: dayItems });
  }

  return result;
}

export function getNextUpcomingBooking(
  items: ScheduleItem[],
  now = new Date()
) {
  const endToday = endOfDay(now).getTime();
  return (
    items.find(
      (item) =>
        item.startsAtMs > endToday &&
        item.scheduleStatus !== "completed" &&
        item.bookingStatus !== "cancelled"
    ) ??
    items.find(
      (item) =>
        item.startsAtMs > now.getTime() &&
        item.scheduleStatus === "upcoming"
    ) ??
    null
  );
}

/** Most recently finished bookings, one entry per booking (latest session). */
export function getRecentCompletedBookings(
  items: ScheduleItem[],
  limit = 3,
  excludeBookingIds: ReadonlySet<string> = new Set()
) {
  const seen = new Set<string>();
  return items
    .filter(
      (item) =>
        item.scheduleStatus === "completed" &&
        !excludeBookingIds.has(item.bookingId)
    )
    .sort((a, b) => b.endsAtMs - a.endsAtMs)
    .filter((item) => {
      if (seen.has(item.bookingId)) return false;
      seen.add(item.bookingId);
      return true;
    })
    .slice(0, limit);
}

export function countUpcomingThisWeek(items: ScheduleItem[], now = new Date()) {
  const { start, end } = getWeekRange(now);
  const bookingIds = new Set<string>();
  for (const item of items) {
    if (item.bookingStatus === "cancelled" || item.bookingStatus === "failed") {
      continue;
    }
    if (item.startsAtMs < now.getTime()) continue;
    if (item.startsAtMs < start.getTime() || item.startsAtMs > end.getTime()) {
      continue;
    }
    bookingIds.add(item.bookingId);
  }
  return bookingIds.size;
}

export function getBookingSummary(
  items: ScheduleItem[],
  now = new Date()
): DashboardStats {
  const todayStart = startOfDay(now).getTime();
  const todayEnd = endOfDay(now).getTime();
  const week = getWeekRange(now);
  const month = getMonthRange(now);

  const todayIds = new Set<string>();
  const weekIds = new Set<string>();
  const monthIds = new Set<string>();

  for (const item of items) {
    if (item.bookingStatus === "cancelled" || item.bookingStatus === "failed") {
      continue;
    }
    if (item.startsAtMs >= todayStart && item.startsAtMs <= todayEnd) {
      todayIds.add(item.bookingId);
    }
    if (
      item.startsAtMs >= week.start.getTime() &&
      item.startsAtMs <= week.end.getTime()
    ) {
      weekIds.add(item.bookingId);
    }
    if (
      item.startsAtMs >= month.start.getTime() &&
      item.startsAtMs <= month.end.getTime()
    ) {
      monthIds.add(item.bookingId);
    }
  }

  return {
    today: todayIds.size,
    thisWeek: weekIds.size,
    thisMonth: monthIds.size,
  };
}

export function bookingStatusLabel(status: Booking["status"]) {
  switch (status) {
    case "requested":
      return "Request";
    case "pending":
      return "Pending";
    case "confirmed":
      return "Confirmed";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    case "enquiry":
      return "Enquiry";
    case "cancelled":
      return "Cancelled";
  }
}

export function getSetupChecklist(input: {
  packageCount: number;
  timeSlotCount: number;
  hasUsername: boolean;
}): ChecklistItem[] {
  return [
    {
      id: "package",
      label: "Add event",
      done: input.packageCount > 0,
      href: "/dashboard/settings/events",
    },
    {
      id: "availability",
      label: "Set availability",
      done: input.timeSlotCount > 0,
      href: "/dashboard/settings/time-slots",
    },
    {
      id: "publish",
      label: "Publish booking page",
      done: input.hasUsername,
      href: "/dashboard/profile",
    },
  ];
}

export function scheduleStatusLabel(status: ScheduleStatus) {
  switch (status) {
    case "upcoming":
      return "Upcoming";
    case "in_progress":
      return "In Progress";
    case "completed":
      return "Completed";
  }
}
