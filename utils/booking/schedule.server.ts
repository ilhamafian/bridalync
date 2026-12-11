import type { ClientSession } from "mongodb";

import { getMongoClient } from "@/lib/mongodb";
import { blockedDateModel } from "@/models/BlockedDate";
import { blockedSlotModel } from "@/models/BlockedSlot";
import { bookingModel } from "@/models/Booking";
import { SettingModel } from "@/models/Setting";
import { UserModel } from "@/models/User";
import { timeBlockModel } from "@/models/TimeBlock";
import type { Address } from "@/schemas/addressSchema";
import type { Booking } from "@/schemas/bookingSchema";
import type { TimeBlock } from "@/schemas/timeBlockSchema";
import {
  getOccupiedSlotsFromBookings,
  isSessionSlotTaken,
  SLOT_HOLDING_STATUSES,
  toDateKey,
} from "@/utils/booking/availability";
import { buildActiveSlotHoldingFilter } from "@/utils/booking/expiry";
import {
  getEffectiveBookingUntil,
  isPastBookingWindow,
} from "@/utils/booking/bookingWindow";
import {
  buildBlockedDateSet,
  isDateBlocked,
} from "@/utils/booking/blockedDates";
import { fetchDriveLeg } from "@/utils/booking/roadDistance.server";
import {
  assessStart,
  busyFromDuration,
  busyFromStoredSpan,
  expandBlockAround,
  listReadyByOptions,
  partsFromAbsolute,
  previousLocatedStop,
  resolveSchedule,
  shiftDateKey,
  toAbsolute,
  type BusyInterval,
  type DriveLookup,
  type DriveResult,
  type ScheduleWarning,
  type TravelPolicy,
} from "@/utils/booking/schedule";
import type { SessionTravelEstimate } from "@/utils/booking/sessionTravel";
import { getSchedulingMode } from "@/utils/booking/schedulingMode";
import { getSlotIndexRange } from "@/utils/booking/slots";
import { getTravelBufferDateKeys } from "@/utils/booking/travelBuffer";
import { formatDate } from "@/utils/utils";

const MINUTES_PER_DAY = 24 * 60;
const DEFAULT_STATIC_TRAVEL_SAFETY_BUFFER_MINUTES = 10;

/**
 * Extra safety buffer added on top of `travel_buffer_minutes` during Stage 1
 * static availability screening, since static estimates exclude live traffic.
 */
function getStaticTravelSafetyBufferMinutes(): number {
  const raw = process.env.STATIC_TRAVEL_SAFETY_BUFFER_MINUTES;
  if (raw == null || raw.trim() === "") {
    return DEFAULT_STATIC_TRAVEL_SAFETY_BUFFER_MINUTES;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : DEFAULT_STATIC_TRAVEL_SAFETY_BUFFER_MINUTES;
}

export class ScheduleRejectedError extends Error {
  readonly reason?: string;
  constructor(message: string, reason?: string) {
    super(message);
    this.name = "ScheduleRejectedError";
    this.reason = reason;
  }
}

/** Client-facing copy: travel details stay on the stylist dashboard. */
export function publicScheduleErrorMessage(error: ScheduleRejectedError): string {
  if (error.reason === "travel" || error.reason === "travel_unknown") {
    return "That time is no longer available due to travel time between bookings. Please choose another time.";
  }
  if (error.reason === "outside_hours") {
    return "That time is outside working hours or doesn't leave enough time to travel back. Please choose another time.";
  }
  return error.message;
}

export type ScheduleSessionInput = {
  date: Date | string;
  time_slot: { startTime: string; endTime: string };
  ends_next_day?: boolean;
  location?: Address;
  walk_in?: boolean;
};

export type PublicStart = {
  time: string;
  /** `ok` fits the drive. `tight` and `unknown` are only returned when requests are on. */
  travel: "ok" | "tight" | "unknown";
};

export type PublicReadyBy = {
  /** Session end. The client picks this as the time they need to be ready. */
  time: string;
  startTime: string;
  /** False when that end time is booked, blocked, or the drive does not fit. */
  available: boolean;
  travel: PublicStart["travel"];
};

export function locationKeyFromAddress(address?: Address | null): string | null {
  if (!address?.location) return null;
  const { lat, lng } = address.location;
  return `${lat.toFixed(6)},${lng.toFixed(6)}`;
}

function spanDurationMinutes(session: ScheduleSessionInput): number {
  const stored = busyFromStoredSpan({
    dateKey: "2026-01-01",
    startTime: session.time_slot.startTime,
    endTime: session.time_slot.endTime,
    endsNextDay: session.ends_next_day,
  });
  return stored.endMin - stored.startMin;
}

function absoluteToDate(absMin: number): Date {
  const day = Math.floor(absMin / MINUTES_PER_DAY);
  const minute = absMin - day * MINUTES_PER_DAY;
  const utc = new Date(day * 86_400_000);
  const year = utc.getUTCFullYear();
  const month = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const date = String(utc.getUTCDate()).padStart(2, "0");
  const hours = String(Math.floor(minute / 60)).padStart(2, "0");
  const mins = String(minute % 60).padStart(2, "0");
  return new Date(`${year}-${month}-${date}T${hours}:${mins}:00+08:00`);
}

function rememberPin(
  pins: Map<string, { lat: number; lng: number }>,
  address?: Address | null
) {
  const key = locationKeyFromAddress(address);
  if (key && address) pins.set(key, address.location);
  return key;
}

function driveMemoKey(
  fromKey: string,
  toKey: string,
  mode: "traffic" | "static",
  departAbsoluteMin: number
) {
  return mode === "static"
    ? `${fromKey}>${toKey}@static`
    : `${fromKey}>${toKey}@traffic@${departAbsoluteMin}`;
}

async function preloadDrives(
  pairs: Array<{ fromKey: string; toKey: string; departAbsoluteMin: number }>,
  pins: Map<string, { lat: number; lng: number }>,
  mode: "traffic" | "static"
): Promise<DriveLookup> {
  const cache = new Map<string, DriveResult>();
  const seen = new Set<string>();
  const pending: typeof pairs = [];
  for (const pair of pairs) {
    if (pair.fromKey === pair.toKey) continue;
    const memoKey = driveMemoKey(
      pair.fromKey,
      pair.toKey,
      mode,
      pair.departAbsoluteMin
    );
    if (seen.has(memoKey)) continue;
    seen.add(memoKey);
    pending.push(pair);
  }
  await Promise.all(
    pending.map(async (pair) => {
      const memoKey = driveMemoKey(
        pair.fromKey,
        pair.toKey,
        mode,
        pair.departAbsoluteMin
      );
      const origin = pins.get(pair.fromKey);
      const destination = pins.get(pair.toKey);
      if (!origin || !destination) {
        cache.set(memoKey, { status: "unknown" });
        return;
      }
      try {
        const leg = await fetchDriveLeg(
          origin,
          destination,
          absoluteToDate(pair.departAbsoluteMin),
          mode
        );
        cache.set(memoKey, {
          status: "ok",
          driveMinutes: Math.ceil(leg.durationSeconds / 60),
        });
      } catch (error) {
        console.error("Drive estimate failed:", error);
        cache.set(memoKey, { status: "unknown" });
      }
    })
  );
  return (fromKey, toKey, departAbsoluteMin) => {
    if (fromKey === toKey) return { status: "ok", driveMinutes: 0 };
    return (
      cache.get(driveMemoKey(fromKey, toKey, mode, departAbsoluteMin)) ?? {
        status: "unknown",
      }
    );
  };
}

function neighborPairs(
  candidate: BusyInterval,
  neighbors: readonly BusyInterval[]
): Array<{ fromKey: string; toKey: string; departAbsoluteMin: number }> {
  if (!candidate.locationKey) return [];
  const candidateAbs = toAbsolute(candidate);
  const pairs: Array<{ fromKey: string; toKey: string; departAbsoluteMin: number }> = [];
  for (const interval of neighbors) {
    if (!interval.locationKey || interval.locationKey === candidate.locationKey) continue;
    const abs = toAbsolute(interval);
    if (abs.absEnd <= candidateAbs.absStart) {
      pairs.push({
        fromKey: interval.locationKey,
        toKey: candidate.locationKey,
        departAbsoluteMin: abs.absEnd,
      });
    } else if (candidateAbs.absEnd <= abs.absStart) {
      pairs.push({
        fromKey: candidate.locationKey,
        toKey: interval.locationKey,
        departAbsoluteMin: candidateAbs.absEnd,
      });
    }
  }
  return pairs;
}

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

function unavailableCopy(reason: string, session: ScheduleSessionInput): string {
  const date = formatDate(session.date);
  if (reason === "travel") {
    return "There isn't enough time to drive there before that start.";
  }
  if (reason === "outside_hours") {
    return `${session.time_slot.startTime} isn't within working hours.`;
  }
  if (reason === "blocked_date") {
    return `${date} is blocked and unavailable for booking.`;
  }
  return `The ${session.time_slot.startTime} time on ${date} is no longer available.`;
}

type Occupancy = {
  busy: BusyInterval[];
  pins: Map<string, { lat: number; lng: number }>;
  blockedKeys: Set<string>;
  bufferKeys: Set<string>;
  schedule: ReturnType<typeof resolveSchedule>;
  bufferMinutes: number;
  bookingUntil: ReturnType<typeof getEffectiveBookingUntil>;
  baseLocation: Address | null;
};

async function loadOccupancy(
  freelancerUserId: string,
  dateKeys: string[],
  options?: { excludeBookingId?: string; applyTravelBuffers?: boolean; mongoSession?: ClientSession }
): Promise<Occupancy> {
  const findOptions = { session: options?.mongoSession };
  const windowKeys = new Set<string>();
  for (const dateKey of dateKeys) {
    if (!dateKey) continue;
    windowKeys.add(dateKey);
    windowKeys.add(shiftDateKey(dateKey, -1));
    windowKeys.add(shiftDateKey(dateKey, 1));
  }
  const bookingQuery = {
    freelancerUserId,
    ...buildActiveSlotHoldingFilter(),
  };
  const blockedDateQuery = { user_id: freelancerUserId, date: { $in: dateKeys } };
  const blockedSlotQuery = { user_id: freelancerUserId, date: { $in: dateKeys } };
  const blockQuery = { user_id: freelancerUserId };
  // A ClientSession accepts one operation at a time. Parallel finds on the
  // transaction session make the server reject the second one (code 117).
  const [holdingBookings, blockedDocs, blockedSlotDocs, blockDocs, settings] =
    options?.mongoSession
      ? [
          await bookingModel.find(bookingQuery, findOptions),
          await blockedDateModel.find(blockedDateQuery, findOptions),
          await blockedSlotModel.find(blockedSlotQuery, findOptions),
          await timeBlockModel.find(blockQuery, findOptions),
          await new SettingModel().findSettingsByUserId(freelancerUserId),
        ]
      : await Promise.all([
          bookingModel.find(bookingQuery, findOptions),
          blockedDateModel.find(blockedDateQuery, findOptions),
          blockedSlotModel.find(blockedSlotQuery, findOptions),
          timeBlockModel.find(blockQuery, findOptions),
          new SettingModel().findSettingsByUserId(freelancerUserId),
        ]);

  const pins = new Map<string, { lat: number; lng: number }>();
  const bookingBusy: BusyInterval[] = [];
  for (const booking of holdingBookings as Booking[]) {
    if (options?.excludeBookingId && String(booking._id) === options.excludeBookingId) {
      continue;
    }
    for (const session of booking.sessions) {
      if (session.status === "cancelled") continue;
      const dateKey = toDateKey(session.date);
      if (!dateKey) continue;
      bookingBusy.push(
        busyFromStoredSpan({
          dateKey,
          startTime: session.time_slot.startTime,
          endTime: session.time_slot.endTime,
          endsNextDay: session.ends_next_day,
          locationKey: rememberPin(pins, session.location),
        })
      );
    }
  }
  const blockBusy = (blockDocs as TimeBlock[]).flatMap((block) =>
    [...windowKeys].flatMap((dateKey) =>
      expandBlockAround(
        {
          start: new Date(block.start),
          end: new Date(block.end),
          recurrence: block.recurrence,
        },
        dateKey
      )
    )
  );
  const slotBusy = blockedSlotDocs.map((slot) =>
    busyFromStoredSpan({
      dateKey: slot.date,
      startTime: slot.startTime,
      endTime: slot.endTime,
    })
  );
  const schedule = resolveSchedule({
    schedule: settings?.schedule,
    timeSlots: settings?.time_slots ?? [],
  });
  return {
    busy: [...bookingBusy, ...blockBusy, ...slotBusy],
    pins,
    blockedKeys: new Set(blockedDocs.map((doc) => doc.date)),
    bufferKeys: options?.applyTravelBuffers
      ? getTravelBufferDateKeys(
          (holdingBookings as Booking[]).filter(
            (booking) => String(booking._id) !== options?.excludeBookingId
          ),
          settings?.travel.travel_buffer_regions
        )
      : new Set<string>(),
    schedule,
    bufferMinutes:
      settings?.schedule?.travel_buffer_minutes ?? schedule.travel_buffer_minutes,
    bookingUntil: getEffectiveBookingUntil(settings),
    baseLocation: settings?.travel.location ?? null,
  };
}

/** Listed time slots: overlap with bookings, blocked slots, blocked dates, and travel days. */
async function assertListedSlotsAvailable(
  freelancerUserId: string,
  sessions: ScheduleSessionInput[],
  options?: {
    requireListedSlots?: boolean;
    applyTravelBuffers?: boolean;
    excludeBookingId?: string;
  }
) {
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

export async function assertSessionsAvailable(
  freelancerUserId: string,
  sessions: ScheduleSessionInput[],
  options?: {
    /** Slot accounts: the span must line up with listed time slots. Ignored for dynamic. */
    requireListedSlots?: boolean;
    applyTravelBuffers?: boolean;
    excludeBookingId?: string;
    travelPolicy?: TravelPolicy;
    mongoSession?: ClientSession;
    driveMode?: "traffic" | "static";
  }
): Promise<ScheduleWarning[]> {
  const user = await new UserModel().findById(freelancerUserId);
  if (getSchedulingMode(user ?? {}) !== "dynamic") {
    await assertListedSlotsAvailable(freelancerUserId, sessions, options);
    return [];
  }
  const policy = options?.travelPolicy ?? "hide";
  const dateKeys = sessions.map((session) => toDateKey(session.date)).filter(Boolean);
  const occupancy = await loadOccupancy(freelancerUserId, dateKeys, options);
  for (const session of sessions) rememberPin(occupancy.pins, session.location);

  const ownBusy = sessions.map((session) => {
    const dateKey = toDateKey(session.date);
    if (!dateKey) return null;
    return busyFromStoredSpan({
      dateKey,
      startTime: session.time_slot.startTime,
      endTime: session.time_slot.endTime,
      endsNextDay: session.ends_next_day,
      locationKey: locationKeyFromAddress(session.location),
    });
  });

  const baseLocationKey = rememberPin(occupancy.pins, occupancy.baseLocation);
  const pairs = sessions.flatMap((session, index) => {
    const dateKey = toDateKey(session.date);
    const locationKey = locationKeyFromAddress(session.location);
    if (!dateKey || !locationKey || policy === "skip") return [];
    const candidate = busyFromStoredSpan({
      dateKey,
      startTime: session.time_slot.startTime,
      endTime: session.time_slot.endTime,
      endsNextDay: session.ends_next_day,
      locationKey,
    });
    const others = ownBusy.filter(
      (interval, otherIndex): interval is BusyInterval =>
        interval !== null && otherIndex !== index
    );
    const legPairs = neighborPairs(candidate, [...occupancy.busy, ...others]);
    if (baseLocationKey && locationKey !== baseLocationKey) {
      legPairs.push({
        fromKey: locationKey,
        toKey: baseLocationKey,
        departAbsoluteMin: toAbsolute(candidate).absEnd,
      });
    }
    return legPairs;
  });
  const drive = await preloadDrives(
    pairs,
    occupancy.pins,
    options?.driveMode ?? "traffic"
  );

  const warnings: ScheduleWarning[] = [];
  for (const [index, session] of sessions.entries()) {
    const dateKey = toDateKey(session.date);
    if (!dateKey) throw new ScheduleRejectedError("Choose a date for every session.");
    if (isPastBookingWindow(session.date, occupancy.bookingUntil)) {
      throw new ScheduleRejectedError(
        `${formatDate(session.date)} is outside the open booking period.`
      );
    }
    if (isDateBlocked(session.date, occupancy.blockedKeys) || occupancy.bufferKeys.has(dateKey)) {
      throw new ScheduleRejectedError(
        `${formatDate(session.date)} is blocked and unavailable for booking.`
      );
    }
    const locationKey = locationKeyFromAddress(session.location);
    const ownSessions = ownBusy.filter(
      (interval, otherIndex): interval is BusyInterval =>
        interval !== null && otherIndex !== index
    );
    const assessment = assessStart({
      dateKey,
      startTime: session.time_slot.startTime,
      durationMinutes: spanDurationMinutes(session),
      schedule: occupancy.schedule,
      busy: occupancy.busy,
      blockedDates: occupancy.blockedKeys,
      ownSessions,
      locationKey,
      baseLocationKey,
      travelBufferMinutes: occupancy.bufferMinutes,
      travelPolicy: locationKey ? policy : "skip",
      drive,
    });
    if (!assessment.available) {
      throw new ScheduleRejectedError(
        unavailableCopy(assessment.reason, session),
        assessment.reason
      );
    }
    if (policy === "warn") warnings.push(...assessment.warnings);
  }
  return warnings;
}

/** Start times for one session. Duration is the caller's already-resolved length. */
export async function listSessionStarts(input: {
  freelancerUserId: string;
  dateKey: string;
  durationMinutes: number;
  location?: Address | null;
  ownSessions?: ScheduleSessionInput[];
  excludeBookingId?: string;
  travelPolicy: TravelPolicy;
  applyTravelBuffers?: boolean;
}): Promise<{ starts: PublicStart[]; readyBy: PublicReadyBy[] }> {
  const occupancy = await loadOccupancy(
    input.freelancerUserId,
    [input.dateKey, ...(input.ownSessions ?? []).map((session) => toDateKey(session.date))],
    {
      excludeBookingId: input.excludeBookingId,
      applyTravelBuffers: input.applyTravelBuffers,
    }
  );
  const locationKey = rememberPin(occupancy.pins, input.location);
  const ownSessions = (input.ownSessions ?? [])
    .map((session) => {
      const dateKey = toDateKey(session.date);
      if (!dateKey) return null;
      return busyFromStoredSpan({
        dateKey,
        startTime: session.time_slot.startTime,
        endTime: session.time_slot.endTime,
        endsNextDay: session.ends_next_day,
        locationKey: rememberPin(occupancy.pins, session.location),
      });
    })
    .filter((interval): interval is BusyInterval => interval !== null);

  const baseOptions = listReadyByOptions({
    dateKey: input.dateKey,
    durationMinutes: input.durationMinutes,
    schedule: occupancy.schedule,
    busy: occupancy.busy,
    blockedDates: occupancy.blockedKeys,
    ownSessions,
    travelBufferMinutes: occupancy.bufferMinutes,
    travelPolicy: "skip",
  });

  const baseLocationKey = rememberPin(occupancy.pins, occupancy.baseLocation);
  const stageOneBufferMinutes =
    occupancy.bufferMinutes + getStaticTravelSafetyBufferMinutes();
  let drive: DriveLookup = () => ({ status: "unknown" });
  if (locationKey && input.travelPolicy !== "skip") {
    const candidates = baseOptions
      .filter((option) => option.available)
      .map((option) =>
        busyFromDuration(
          input.dateKey,
          option.startTime,
          input.durationMinutes,
          locationKey
        )
      );
    drive = await preloadDrives(
      candidates.flatMap((candidate) => {
        const pairs = neighborPairs(candidate, [...occupancy.busy, ...ownSessions]);
        if (baseLocationKey && locationKey !== baseLocationKey) {
          pairs.push({
            fromKey: locationKey,
            toKey: baseLocationKey,
            departAbsoluteMin: toAbsolute(candidate).absEnd,
          });
        }
        return pairs;
      }),
      occupancy.pins,
      "static"
    );
  }

  const readyBy: PublicReadyBy[] = baseOptions.map((option) => {
    if (!option.available || !locationKey || input.travelPolicy === "skip") {
      return { ...option, travel: "ok" as const };
    }
    const assessment = assessStart({
      dateKey: input.dateKey,
      startTime: option.startTime,
      durationMinutes: input.durationMinutes,
      schedule: occupancy.schedule,
      busy: occupancy.busy,
      blockedDates: occupancy.blockedKeys,
      ownSessions,
      locationKey,
      baseLocationKey,
      travelBufferMinutes: stageOneBufferMinutes,
      travelPolicy: input.travelPolicy,
      drive,
    });
    const travel = assessment.warnings.some((warning) => warning.code === "travel_unknown")
      ? "unknown"
      : assessment.warnings.length > 0
        ? "tight"
        : "ok";
    return { ...option, available: assessment.available, travel };
  });
  const starts = readyBy
    .filter((option) => option.available)
    .map((option) => ({ time: option.startTime, travel: option.travel }));
  return { starts, readyBy };
}

/**
 * Drive into each session for the stylist reviewing a request.
 * The previous stop is the latest located booking within 18 hours.
 * With no recent stop, the drive is from the saved base.
 */
function travelReviewKey(
  bufferMinutes: number,
  plans: Array<
    | { kind: "previous" | "base"; index: number; fromKey: string; toKey: string; departAbsoluteMin: number; startAbs: number; gapMinutes: number | null; arriveBy: string }
    | SessionTravelEstimate
  >
): string {
  return JSON.stringify({
    bufferMinutes,
    plans: plans.map((plan) =>
      "kind" in plan
        ? {
            kind: plan.kind,
            index: plan.index,
            from: plan.fromKey,
            to: plan.toKey,
            depart: plan.departAbsoluteMin,
            start: plan.startAbs,
            gap: plan.gapMinutes,
            arriveBy: plan.arriveBy,
          }
        : { kind: plan.source, index: plan.index, arriveBy: plan.arriveBy }
    ),
  });
}

export async function estimateBookingTravel(
  freelancerUserId: string,
  bookingId: string,
  sessions: Array<ScheduleSessionInput & { status?: string }>,
  stored?: { key: string; sessions: SessionTravelEstimate[] } | null
): Promise<{ sessions: SessionTravelEstimate[]; key: string; store: boolean }> {
  const dateKeys = sessions
    .map((session) => toDateKey(session.date))
    .filter((key): key is string => Boolean(key));
  const occupancy = await loadOccupancy(freelancerUserId, dateKeys, {
    excludeBookingId: bookingId,
  });
  const baseKey = rememberPin(occupancy.pins, occupancy.baseLocation);
  const own = sessions.map((session) => {
    if (session.status === "cancelled") return null;
    const dateKey = toDateKey(session.date);
    const locationKey = rememberPin(occupancy.pins, session.location);
    if (!dateKey || !locationKey) return null;
    return busyFromStoredSpan({
      dateKey,
      startTime: session.time_slot.startTime,
      endTime: session.time_slot.endTime,
      endsNextDay: session.ends_next_day,
      locationKey,
    });
  });

  type DrivePlan = {
    index: number;
    kind: "previous" | "base";
    arriveBy: string;
    fromKey: string;
    toKey: string;
    departAbsoluteMin: number;
    gapMinutes: number | null;
    startAbs: number;
    dateKey: string;
  };
  const plans: Array<DrivePlan | SessionTravelEstimate> = sessions.map(
    (session, index) => {
      const arriveBy = session.time_slot.startTime;
      const empty = (source: SessionTravelEstimate["source"]): SessionTravelEstimate => ({
        index,
        source,
        driveMinutes: source === "same_place" ? 0 : null,
        arriveAt: null,
        arrivesNextDay: false,
        leaveBy: null,
        leavesPreviousDay: false,
        arriveBy,
        bufferMinutes: occupancy.bufferMinutes,
        spareMinutes: null,
        tight: false,
      });
      const placed = own[index];
      if (!placed?.locationKey) return empty("none");
      const neighbors = [
        ...occupancy.busy,
        ...own.filter((interval, otherIndex): interval is BusyInterval =>
          interval !== null && otherIndex !== index
        ),
      ];
      const previous = previousLocatedStop(placed, neighbors);
      if (previous?.stop.locationKey === placed.locationKey) {
        return empty("same_place");
      }
      if (previous?.stop.locationKey) {
        return {
          index,
          kind: "previous" as const,
          arriveBy,
          fromKey: previous.stop.locationKey,
          toKey: placed.locationKey,
          departAbsoluteMin: previous.departAbsoluteMin,
          gapMinutes: previous.gapMinutes,
          startAbs: toAbsolute(placed).absStart,
          dateKey: placed.dateKey,
        };
      }
      if (baseKey && baseKey === placed.locationKey) return empty("at_base");
      if (!baseKey) return empty("none");
      return {
        index,
        kind: "base" as const,
        arriveBy,
        fromKey: baseKey,
        toKey: placed.locationKey,
        departAbsoluteMin: toAbsolute(placed).absStart,
        gapMinutes: null,
        startAbs: toAbsolute(placed).absStart,
        dateKey: placed.dateKey,
      };
    }
  );

  const key = travelReviewKey(occupancy.bufferMinutes, plans);
  if (stored?.key === key && stored.sessions.length === plans.length) {
    return { sessions: stored.sessions, key, store: false };
  }

  const drivePlans = plans.filter(
    (plan): plan is DrivePlan => "kind" in plan
  );
  const drive = await preloadDrives(
    drivePlans.map((plan) => ({
      fromKey: plan.fromKey,
      toKey: plan.toKey,
      departAbsoluteMin: plan.departAbsoluteMin,
    })),
    occupancy.pins,
    "traffic"
  );

  const estimates = plans.map((plan) => {
    if (!("kind" in plan)) return plan;
    const result = drive(plan.fromKey, plan.toKey, plan.departAbsoluteMin);
    const shared = {
      index: plan.index,
      arriveBy: plan.arriveBy,
      bufferMinutes: occupancy.bufferMinutes,
      arriveAt: null as string | null,
      arrivesNextDay: false,
      leaveBy: null as string | null,
      leavesPreviousDay: false,
      spareMinutes: null as number | null,
      tight: false,
    };
    if (result.status !== "ok") {
      return { ...shared, source: plan.kind, driveMinutes: null };
    }
    const leave = partsFromAbsolute(plan.startAbs - result.driveMinutes);
    const leaveBy = {
      leaveBy: leave.time,
      leavesPreviousDay: leave.dateKey !== plan.dateKey,
    };
    if (plan.kind === "base") {
      return {
        ...shared,
        source: "base" as const,
        driveMinutes: result.driveMinutes,
        ...leaveBy,
      };
    }
    const arrival = partsFromAbsolute(plan.departAbsoluteMin + result.driveMinutes);
    const spareMinutes = (plan.gapMinutes ?? 0) - result.driveMinutes;
    return {
      ...shared,
      source: "previous" as const,
      driveMinutes: result.driveMinutes,
      arriveAt: arrival.time,
      arrivesNextDay: arrival.dateKey !== plan.dateKey,
      spareMinutes,
      tight: spareMinutes < occupancy.bufferMinutes,
      ...leaveBy,
    };
  });
  const store = estimates.every(
    (estimate) =>
      (estimate.source !== "previous" && estimate.source !== "base") ||
      estimate.driveMinutes != null
  );
  return { sessions: estimates, key, store };
}
