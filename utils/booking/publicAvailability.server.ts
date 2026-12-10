import { z } from "zod";

import { bookingModel } from "@/models/Booking";
import { PackageModel } from "@/models/Package";
import { SettingModel } from "@/models/Setting";
import { UserModel } from "@/models/User";
import { addressSchema } from "@/schemas/addressSchema";
import { timeOfDaySchema } from "@/schemas/settingSchema";
import { getEventSessions } from "@/utils/booking/events";
import {
  clockFromDuration,
  formatClock,
  parseClock,
  resolveSessionDurationMinutes,
  usualSlotLengthMinutes,
} from "@/utils/booking/schedule";
import { type TravelPolicy } from "@/utils/booking/schedule";
import { listSessionStarts } from "@/utils/booking/schedule.server";
import { getUserRoles } from "@/schemas/roleSchema";
import { getSchedulingMode } from "@/utils/booking/schedulingMode";
import { findCatalogStyle } from "@/utils/booking/styleCatalog.server";

const ownSessionSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: timeOfDaySchema,
  /** When set, the session ends at this time and the start is duration earlier. */
  readyBy: timeOfDaySchema.optional(),
  sessionOrder: z.number().int().nonnegative(),
  styleId: z.string().optional(),
  location: addressSchema.optional(),
  walkIn: z.boolean().optional(),
});

export const availabilityRequestSchema = z.object({
  eventId: z.string().min(1),
  sessionOrder: z.number().int().nonnegative(),
  styleId: z.string().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  location: addressSchema.optional(),
  walkIn: z.boolean().optional(),
  ownSessions: z.array(ownSessionSchema).max(12).optional(),
  excludeBookingId: z.string().optional(),
});

async function variantDuration(styleId: string | undefined, userId: string) {
  if (!styleId) return undefined;
  const separator = styleId.lastIndexOf(":");
  if (separator === -1) return undefined;
  const docId = styleId.slice(0, separator);
  const order = Number.parseInt(styleId.slice(separator + 1), 10);
  if (!docId || Number.isNaN(order)) return undefined;
  const style = await findCatalogStyle(docId);
  if (!style || style.user_id !== userId) return undefined;
  return style.variants.find((variant) => variant.order === order)?.duration_minutes;
}

export async function listEventStarts(
  userId: string,
  body: z.infer<typeof availabilityRequestSchema>,
  options: { travelPolicy: TravelPolicy; applyTravelBuffers: boolean }
) {
  const freelancer = await new UserModel().findById(userId);
  if (getSchedulingMode(freelancer ?? {}) !== "dynamic") {
    return { unavailable: true as const };
  }

  const event = await new PackageModel().findById(body.eventId);
  if (!event || event.user_id !== userId) return null;
  const settings = await new SettingModel().findSettingsByUserId(userId);
  if (!settings) return null;

  const named = getEventSessions(event);
  const session = named[body.sessionOrder] ?? named[0];
  const fallback = usualSlotLengthMinutes(settings.time_slots);
  const eventRole = event.role ?? getUserRoles(freelancer ?? {})[0];
  const useEventDuration = eventRole === "brideassistant";
  const scheduleDuration = settings.schedule?.session_duration_minutes;
  const durationMinutes = resolveSessionDurationMinutes({
    eventDuration: event.duration_minutes,
    sessionDuration: session?.duration_minutes,
    styleDuration: await variantDuration(body.styleId, userId),
    scheduleDuration,
    useEventDuration,
    fallbackMinutes: fallback,
  });

  let excludeBookingId: string | undefined;
  if (body.excludeBookingId) {
    const existing = await bookingModel.findById(body.excludeBookingId);
    if (existing && existing.freelancerUserId === userId) {
      excludeBookingId = body.excludeBookingId;
    }
  }

  const base = settings.travel.location;
  const ownSessions = await Promise.all(
    (body.ownSessions ?? []).map(async (other) => {
      const namedSession = named[other.sessionOrder] ?? named[0];
      const minutes = resolveSessionDurationMinutes({
        eventDuration: event.duration_minutes,
        sessionDuration: namedSession?.duration_minutes,
        styleDuration: await variantDuration(other.styleId, userId),
        scheduleDuration,
        useEventDuration,
        fallbackMinutes: fallback,
      });
      const startMinutes = other.readyBy
        ? parseClock(other.readyBy) - minutes
        : parseClock(other.startTime);
      if (startMinutes < 0) return null;
      const clock = clockFromDuration(formatClock(startMinutes), minutes);
      const location = other.walkIn ? base : other.location;
      return {
        date: new Date(`${other.date}T12:00:00+08:00`),
        time_slot: { startTime: clock.startTime, endTime: clock.endTime },
        ends_next_day: clock.ends_next_day,
        ...(location ? { location } : {}),
        ...(other.walkIn ? { walk_in: true } : {}),
      };
    })
  );
  const placedSessions = ownSessions.filter(
    (session): session is NonNullable<(typeof ownSessions)[number]> => session !== null
  );

  const location = body.walkIn ? base : body.location;
  const listed = await listSessionStarts({
    freelancerUserId: userId,
    dateKey: body.date,
    durationMinutes,
    location,
    ownSessions: placedSessions,
    excludeBookingId,
    travelPolicy: location ? options.travelPolicy : "skip",
    applyTravelBuffers: options.applyTravelBuffers,
  });

  return { durationMinutes, starts: listed.starts, readyBy: listed.readyBy };
}
