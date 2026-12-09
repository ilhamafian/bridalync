import { createBooking, bookingModel } from "@/models/Booking";
import type { Booking } from "@/schemas/bookingSchema";
import type { AppleCalendarDeviceEvent, AppleCalendarPreviewEvent } from "@/utils/apple/types";
import {
  getOccupiedSlotsFromBookings,
  isSessionSlotTaken,
  normalizeSessionDate,
  toDateKey,
  BOOKING_TIMEZONE,
} from "@/utils/booking/availability";
import { serializeBooking } from "@/utils/booking/serializeBooking";
import { googleDateTimeToSlot, GOOGLE_IMPORT_CONTACT_EMAIL } from "@/utils/google/calendar";

export const APPLE_IMPORT_PACKAGE_ID = "apple-import";

const EMPTY_INVOICE = {
  lineItems: [{ label: "Imported from Apple Calendar", amountRm: 0 }],
  totalRm: 0,
  depositRm: 0,
  balanceRm: 0,
} as const;

function slotFromEvent(event: Pick<AppleCalendarDeviceEvent, "start" | "end">) {
  const start = googleDateTimeToSlot(event.start);
  let end = googleDateTimeToSlot(event.end);
  if (!start.dateKey || end.dateKey !== start.dateKey || end.hhmm <= start.hhmm) {
    end = { dateKey: start.dateKey, hhmm: "23:59" };
  }

  return {
    date: normalizeSessionDate(event.start),
    dateKey: start.dateKey,
    time_slot: {
      startTime: start.hhmm,
      endTime: end.hhmm,
    },
  };
}

function labels(event: AppleCalendarDeviceEvent) {
  const startDate = new Date(event.start);
  const dateLabel = new Intl.DateTimeFormat("en-GB", {
    timeZone: BOOKING_TIMEZONE,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(startDate);
  const slot = slotFromEvent(event);
  return {
    dateLabel,
    timeLabel: `${slot.time_slot.startTime} – ${slot.time_slot.endTime}`,
  };
}

export async function previewAppleCalendarEvents(input: {
  freelancerUserId: string;
  events: AppleCalendarDeviceEvent[];
}) {
  const existing = await bookingModel.find({
    freelancerUserId: input.freelancerUserId,
  });
  const importedIds = new Set(
    existing
      .map((booking) => booking.appleEventId)
      .filter((value): value is string => Boolean(value))
  );
  const occupied = getOccupiedSlotsFromBookings(existing);
  const events: AppleCalendarPreviewEvent[] = [];

  for (const event of input.events) {
    const title = event.title.trim();
    const start = new Date(event.start);
    const end = new Date(event.end);
    if (!event.id || !title || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      continue;
    }

    const slot = slotFromEvent(event);
    if (!slot.dateKey || !toDateKey(slot.date)) continue;

    const { dateLabel, timeLabel } = labels(event);
    events.push({
      id: event.id,
      title,
      start: start.toISOString(),
      end: end.toISOString(),
      dateLabel,
      timeLabel,
      alreadyImported: importedIds.has(event.id),
      conflict: isSessionSlotTaken(slot, occupied),
    });
  }

  events.sort(
    (left, right) => new Date(left.start).getTime() - new Date(right.start).getTime()
  );

  return { events };
}

export async function importAppleCalendarEvents(input: {
  freelancerUserId: string;
  freelancerUsername: string;
  events: AppleCalendarPreviewEvent[];
}) {
  const existing = await bookingModel.find({
    freelancerUserId: input.freelancerUserId,
  });
  const importedIds = new Set(
    existing
      .map((booking) => booking.appleEventId)
      .filter((value): value is string => Boolean(value))
  );
  let occupied = getOccupiedSlotsFromBookings(existing);

  const imported = [];
  let skippedExisting = 0;
  let skippedConflict = 0;

  for (const event of input.events) {
    if (importedIds.has(event.id) || event.alreadyImported) {
      skippedExisting += 1;
      continue;
    }

    const start = new Date(event.start);
    const end = new Date(event.end);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      skippedConflict += 1;
      continue;
    }

    const slot = slotFromEvent(event);
    if (isSessionSlotTaken(slot, occupied) || event.conflict) {
      skippedConflict += 1;
      continue;
    }

    const booking = await createBooking({
      freelancerUsername: input.freelancerUsername,
      freelancerUserId: input.freelancerUserId,
      contact: {
        name: event.title,
        email: GOOGLE_IMPORT_CONTACT_EMAIL,
      },
      packageIds: [],
      packageNames: event.title,
      addOnIds: [],
      sessions: [
        {
          status: "scheduled",
          name: event.title,
          packageId: APPLE_IMPORT_PACKAGE_ID,
          order: 0,
          date: slot.date,
          time_slot: slot.time_slot,
        },
      ],
      invoice: { ...EMPTY_INVOICE, lineItems: [...EMPTY_INVOICE.lineItems] },
      paymentOption: "full",
      status: "confirmed",
      paymentChannel: "manual_transfer",
      source: "apple_calendar",
      appleEventId: event.id,
    } satisfies Omit<Booking, "_id">);

    imported.push(serializeBooking(booking));
    importedIds.add(event.id);
    occupied = [
      ...occupied,
      {
        date: slot.dateKey,
        startTime: slot.time_slot.startTime,
        endTime: slot.time_slot.endTime,
      },
    ];
  }

  return { imported, skippedExisting, skippedConflict };
}
