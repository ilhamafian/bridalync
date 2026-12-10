import {
  DEFAULT_DURATION_MINUTES,
  DEFAULT_SCHEDULE_INTERVAL,
  DEFAULT_TRAVEL_BUFFER_MINUTES,
  type ScheduleSetting,
  type TimeSlot,
} from "@/schemas/settingSchema";

const MINUTES_PER_DAY = 24 * 60;

export type BusyInterval = {
  /** Calendar date in Asia/Kuala_Lumpur, YYYY-MM-DD. */
  dateKey: string;
  /** Minutes from midnight of `dateKey`. */
  startMin: number;
  /** Exclusive end, minutes from midnight of `dateKey`. May exceed 24h when the span crosses midnight. */
  endMin: number;
  /** Rounded "lat,lng", or null when this stop has no pin. */
  locationKey?: string | null;
};

export type DriveResult =
  | { status: "ok"; driveMinutes: number }
  | { status: "unknown" };

export type DriveLookup = (
  fromKey: string,
  toKey: string,
  departAbsoluteMin: number
) => DriveResult;

/** `skip` before a venue is known. `hide` rejects a short or unknown gap. `warn` keeps the start. */
export type TravelPolicy = "skip" | "hide" | "warn";

export type ScheduleWarning = {
  code: "tight_travel" | "travel_unknown";
  driveMinutes?: number;
  bufferMinutes: number;
  availableMinutes: number;
};

export type UnavailableReason =
  | "outside_hours"
  | "blocked_date"
  | "overlap"
  | "travel"
  | "travel_unknown";

export type StartAssessment =
  | { available: true; warnings: ScheduleWarning[] }
  | {
      available: false;
      reason: UnavailableReason;
      warnings: ScheduleWarning[];
    };

export type TimeBlockSpan = {
  start: Date;
  end: Date;
  recurrence?: {
    frequency: "daily" | "weekly";
    /** 0 = Sunday … 6 = Saturday, in the Kuala Lumpur calendar. */
    weekdays?: number[];
    /** Inclusive YYYY-MM-DD. */
    until?: string;
  };
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const klFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Kuala_Lumpur",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  weekday: "short",
});

export function parseClock(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return 0;
  return hours * 60 + minutes;
}

export function formatClock(minutes: number): string {
  const normalized = ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hours = Math.floor(normalized / 60);
  const mins = normalized % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

export function dateKeyToDayNumber(dateKey: string): number {
  const [year, month, day] = dateKey.split("-").map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

export function shiftDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function weekdayOfDateKey(dateKey: string): number {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** Kuala Lumpur calendar parts for an absolute instant. */
export function klParts(date: Date): {
  dateKey: string;
  minutes: number;
  weekday: number;
} {
  const parts = klFormatter.formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  let hour = Number(read("hour"));
  if (hour === 24) hour = 0;
  const weekday = WEEKDAYS.indexOf(read("weekday") as (typeof WEEKDAYS)[number]);
  return {
    dateKey: `${read("year")}-${read("month")}-${read("day")}`,
    minutes: hour * 60 + Number(read("minute")),
    weekday: weekday >= 0 ? weekday : weekdayOfDateKey(
      `${read("year")}-${read("month")}-${read("day")}`
    ),
  };
}

export function absoluteStart(dateKey: string, startMin: number): number {
  return dateKeyToDayNumber(dateKey) * MINUTES_PER_DAY + startMin;
}

export function rangesOverlap(
  left: { absStart: number; absEnd: number },
  right: { absStart: number; absEnd: number }
): boolean {
  return left.absStart < right.absEnd && right.absStart < left.absEnd;
}

export function toAbsolute(interval: BusyInterval): {
  absStart: number;
  absEnd: number;
} {
  return {
    absStart: absoluteStart(interval.dateKey, interval.startMin),
    absEnd: absoluteStart(interval.dateKey, interval.endMin),
  };
}

/** A previous stop only counts when the stylist could still be coming from it. */
export const PREVIOUS_STOP_WINDOW_MINUTES = 18 * 60;

export function partsFromAbsolute(absMin: number): { dateKey: string; time: string } {
  const day = Math.floor(absMin / MINUTES_PER_DAY);
  const minute = absMin - day * MINUTES_PER_DAY;
  const date = new Date(day * 86_400_000);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dayOfMonth = String(date.getUTCDate()).padStart(2, "0");
  return { dateKey: `${year}-${month}-${dayOfMonth}`, time: formatClock(minute) };
}

/** The latest located stop that ends before `candidate`, within the travel window. */
export function previousLocatedStop(
  candidate: BusyInterval,
  neighbors: readonly BusyInterval[],
  maxGapMinutes = PREVIOUS_STOP_WINDOW_MINUTES
): { stop: BusyInterval; gapMinutes: number; departAbsoluteMin: number } | null {
  const candidateAbs = toAbsolute(candidate);
  let best: { stop: BusyInterval; absEnd: number } | null = null;
  for (const neighbor of neighbors) {
    if (!neighbor.locationKey) continue;
    const absEnd = toAbsolute(neighbor).absEnd;
    if (absEnd > candidateAbs.absStart) continue;
    if (!best || absEnd > best.absEnd) best = { stop: neighbor, absEnd };
  }
  if (!best) return null;
  const gapMinutes = candidateAbs.absStart - best.absEnd;
  if (gapMinutes > maxGapMinutes) return null;
  return {
    stop: best.stop,
    gapMinutes,
    departAbsoluteMin: best.absEnd,
  };
}

/** Occupied range of a stored session. Uses the saved clock span, not `slot_count`. */
export function busyFromStoredSpan(input: {
  dateKey: string;
  startTime: string;
  endTime: string;
  endsNextDay?: boolean;
  locationKey?: string | null;
}): BusyInterval {
  const startMin = parseClock(input.startTime);
  let endMin = parseClock(input.endTime);
  if (input.endsNextDay || endMin <= startMin) endMin += MINUTES_PER_DAY;
  return {
    dateKey: input.dateKey,
    startMin,
    endMin,
    locationKey: input.locationKey,
  };
}

export function busyFromDuration(
  dateKey: string,
  startTime: string,
  durationMinutes: number,
  locationKey?: string | null
): BusyInterval {
  const startMin = parseClock(startTime);
  return {
    dateKey,
    startMin,
    endMin: startMin + durationMinutes,
    locationKey,
  };
}

export function clockFromDuration(
  startTime: string,
  durationMinutes: number
): { startTime: string; endTime: string; ends_next_day: boolean } {
  const endMin = parseClock(startTime) + durationMinutes;
  return {
    startTime,
    endTime: formatClock(endMin),
    ends_next_day: endMin >= MINUTES_PER_DAY,
  };
}

export function slotLengthMinutes(slot: TimeSlot): number {
  return parseClock(slot.endTime) - parseClock(slot.startTime);
}

/** Most common slot length, or 120 when the list is empty. Ties keep the longer length. */
export function usualSlotLengthMinutes(slots: readonly TimeSlot[]): number {
  const counts = new Map<number, number>();
  for (const slot of slots) {
    const length = slotLengthMinutes(slot);
    if (length <= 0) continue;
    counts.set(length, (counts.get(length) ?? 0) + 1);
  }
  let best = DEFAULT_DURATION_MINUTES;
  let bestCount = 0;
  for (const [length, count] of counts) {
    if (count > bestCount || (count === bestCount && length > best)) {
      best = length;
      bestCount = count;
    }
  }
  return bestCount > 0 ? best : DEFAULT_DURATION_MINUTES;
}

export function deriveSchedule(timeSlots: readonly TimeSlot[]): ScheduleSetting {
  const usable = timeSlots.filter(
    (slot) => slot.startTime < slot.endTime
  );
  if (usable.length === 0) {
    return {
      start: "06:00",
      end: "20:00",
      interval_minutes: DEFAULT_SCHEDULE_INTERVAL,
      travel_buffer_minutes: DEFAULT_TRAVEL_BUFFER_MINUTES,
    };
  }
  const start = [...usable].sort((a, b) =>
    a.startTime.localeCompare(b.startTime)
  )[0].startTime;
  const end = [...usable].sort((a, b) =>
    b.endTime.localeCompare(a.endTime)
  )[0].endTime;
  if (start >= end) {
    return {
      start: "06:00",
      end: "20:00",
      interval_minutes: DEFAULT_SCHEDULE_INTERVAL,
      travel_buffer_minutes: DEFAULT_TRAVEL_BUFFER_MINUTES,
    };
  }
  return {
    start,
    end,
    interval_minutes: DEFAULT_SCHEDULE_INTERVAL,
    travel_buffer_minutes: DEFAULT_TRAVEL_BUFFER_MINUTES,
  };
}

export function resolveSchedule(input: {
  schedule?: ScheduleSetting | null;
  timeSlots: readonly TimeSlot[];
}): ScheduleSetting {
  const schedule = input.schedule ?? deriveSchedule(input.timeSlots);
  return { ...schedule, interval_minutes: DEFAULT_SCHEDULE_INTERVAL };
}

/** Style duration wins, then (for bride assistant) session/event, then working-hours duration, then fallback. */
export function resolveSessionDurationMinutes(input: {
  eventDuration?: number | null;
  sessionDuration?: number | null;
  styleDuration?: number | null;
  scheduleDuration?: number | null;
  /** True for Bride Assistant (per-event/session durations); false uses working-hours duration. */
  useEventDuration?: boolean;
  fallbackMinutes: number;
}): number {
  if (input.useEventDuration === false) {
    return (
      input.styleDuration ??
      input.scheduleDuration ??
      input.fallbackMinutes
    );
  }
  return (
    input.styleDuration ??
    input.sessionDuration ??
    input.eventDuration ??
    input.scheduleDuration ??
    input.fallbackMinutes
  );
}

/** New quotes stay at 1. Legacy multi-slot bookings keep the stored count. */
export function quotationSlotCount(input: {
  legacy: boolean;
  slotCount?: number | null;
}): number {
  if (input.legacy && input.slotCount != null && input.slotCount > 1) {
    return input.slotCount;
  }
  return 1;
}

function templateDurationMinutes(block: TimeBlockSpan): {
  dateKey: string;
  startMin: number;
  durationMin: number;
  weekday: number;
} | null {
  const start = klParts(block.start);
  const end = klParts(block.end);
  const durationMin =
    dateKeyToDayNumber(end.dateKey) * MINUTES_PER_DAY +
    end.minutes -
    (dateKeyToDayNumber(start.dateKey) * MINUTES_PER_DAY + start.minutes);
  if (durationMin <= 0) return null;
  return {
    dateKey: start.dateKey,
    startMin: start.minutes,
    durationMin,
    weekday: start.weekday,
  };
}

/** One occurrence of a manual block on `dateKey`, or null when it does not fall that day. */
export function expandBlockOnDate(
  block: TimeBlockSpan,
  dateKey: string
): BusyInterval | null {
  const template = templateDurationMinutes(block);
  if (!template) return null;

  if (!block.recurrence) {
    if (dateKey !== template.dateKey) {
      const endDay = dateKeyToDayNumber(template.dateKey) +
        Math.floor((template.startMin + template.durationMin - 1) / MINUTES_PER_DAY);
      const day = dateKeyToDayNumber(dateKey);
      if (day < dateKeyToDayNumber(template.dateKey) || day > endDay) return null;
      const startMin =
        (dateKeyToDayNumber(template.dateKey) - day) * MINUTES_PER_DAY +
        template.startMin;
      return {
        dateKey,
        startMin,
        endMin: startMin + template.durationMin,
      };
    }
    return {
      dateKey,
      startMin: template.startMin,
      endMin: template.startMin + template.durationMin,
    };
  }

  if (dateKey < template.dateKey) return null;
  if (block.recurrence.until && dateKey > block.recurrence.until) return null;
  if (block.recurrence.frequency === "weekly") {
    const days = block.recurrence.weekdays?.length
      ? block.recurrence.weekdays
      : [template.weekday];
    if (!days.includes(weekdayOfDateKey(dateKey))) return null;
  }
  return {
    dateKey,
    startMin: template.startMin,
    endMin: template.startMin + template.durationMin,
  };
}

export type AssessStartInput = {
  dateKey: string;
  startTime: string;
  durationMinutes: number;
  schedule: ScheduleSetting;
  /** Slot-holding bookings, manual blocks, and legacy blocked slots. */
  busy: readonly BusyInterval[];
  blockedDates: ReadonlySet<string>;
  /** Other sessions already chosen on this booking. */
  ownSessions?: readonly BusyInterval[];
  /** Venue pin for this start. Travel is skipped until it is known. */
  locationKey?: string | null;
  /** Stylist's home/base pin. When set, the session must finish in time to drive home by `schedule.end`. */
  baseLocationKey?: string | null;
  travelBufferMinutes: number;
  travelPolicy: TravelPolicy;
  drive?: DriveLookup;
};

function outsideWorkingHours(
  startMin: number,
  endMin: number,
  schedule: ScheduleSetting
): boolean {
  const open = parseClock(schedule.start);
  const close = parseClock(schedule.end);
  if (endMin > MINUTES_PER_DAY) return true;
  return startMin < open || endMin > close;
}

function travelWarningsForNeighbor(
  gapMinutes: number,
  fromKey: string,
  toKey: string,
  departAbsoluteMin: number,
  bufferMinutes: number,
  drive: DriveLookup | undefined
): ScheduleWarning | null {
  if (fromKey === toKey) return null;
  const estimate = drive?.(fromKey, toKey, departAbsoluteMin) ?? {
    status: "unknown" as const,
  };
  if (estimate.status === "unknown") {
    return {
      code: "travel_unknown",
      bufferMinutes,
      availableMinutes: gapMinutes,
    };
  }
  const required = estimate.driveMinutes + bufferMinutes;
  if (gapMinutes < required) {
    return {
      code: "tight_travel",
      driveMinutes: estimate.driveMinutes,
      bufferMinutes,
      availableMinutes: gapMinutes,
    };
  }
  return null;
}

function collectTravelWarnings(
  candidate: BusyInterval,
  neighbors: readonly BusyInterval[],
  bufferMinutes: number,
  drive: DriveLookup | undefined
): ScheduleWarning[] {
  const placed = [...neighbors, candidate]
    .filter((interval) => interval.locationKey)
    .map((interval) => ({
      interval,
      abs: toAbsolute(interval),
    }))
    .sort((left, right) => left.abs.absStart - right.abs.absStart);

  const index = placed.findIndex((item) => item.interval === candidate);
  if (index < 0) return [];
  const warnings: ScheduleWarning[] = [];
  const current = placed[index];

  const previous = placed[index - 1];
  if (previous && current.interval.locationKey && previous.interval.locationKey) {
    const warning = travelWarningsForNeighbor(
      current.abs.absStart - previous.abs.absEnd,
      previous.interval.locationKey,
      current.interval.locationKey,
      previous.abs.absEnd,
      bufferMinutes,
      drive
    );
    if (warning) warnings.push(warning);
  }

  const next = placed[index + 1];
  if (next && current.interval.locationKey && next.interval.locationKey) {
    const warning = travelWarningsForNeighbor(
      next.abs.absStart - current.abs.absEnd,
      current.interval.locationKey,
      next.interval.locationKey,
      current.abs.absEnd,
      bufferMinutes,
      drive
    );
    if (warning) warnings.push(warning);
  }
  return warnings;
}

/** The drive finishes after the next session has already started. */
export function driveRunsPastStart(warnings: readonly ScheduleWarning[]): boolean {
  return warnings.some(
    (warning) =>
      warning.code === "tight_travel" &&
      typeof warning.driveMinutes === "number" &&
      warning.availableMinutes < warning.driveMinutes
  );
}

export function assessStart(input: AssessStartInput): StartAssessment {
  const candidate = busyFromDuration(
    input.dateKey,
    input.startTime,
    input.durationMinutes
  );
  const openEnd = candidate.endMin;
  if (outsideWorkingHours(candidate.startMin, openEnd, input.schedule)) {
    return { available: false, reason: "outside_hours", warnings: [] };
  }

  const touchedDates = [input.dateKey];
  if (openEnd > MINUTES_PER_DAY) touchedDates.push(shiftDateKey(input.dateKey, 1));
  if (touchedDates.some((dateKey) => input.blockedDates.has(dateKey))) {
    return { available: false, reason: "blocked_date", warnings: [] };
  }

  const candidateAbs = toAbsolute(candidate);
  const occupied = [...input.busy, ...(input.ownSessions ?? [])];
  if (occupied.some((interval) => rangesOverlap(candidateAbs, toAbsolute(interval)))) {
    return { available: false, reason: "overlap", warnings: [] };
  }

  if (input.travelPolicy === "skip" || !input.locationKey) {
    return { available: true, warnings: [] };
  }

  if (
    input.locationKey &&
    input.baseLocationKey &&
    input.locationKey !== input.baseLocationKey
  ) {
    const close = parseClock(input.schedule.end);
    const homeResult = input.drive?.(
      input.locationKey,
      input.baseLocationKey,
      toAbsolute(candidate).absEnd
    ) ?? { status: "unknown" as const };
    if (homeResult.status === "ok") {
      if (candidate.endMin + homeResult.driveMinutes > close) {
        return { available: false, reason: "outside_hours", warnings: [] };
      }
    } else if (input.travelPolicy === "hide") {
      return { available: false, reason: "travel_unknown", warnings: [] };
    }
  }

  const warnings = collectTravelWarnings(
    { ...candidate, locationKey: input.locationKey },
    [...input.busy, ...(input.ownSessions ?? [])].filter(
      (interval) => interval.locationKey
    ),
    input.travelBufferMinutes,
    input.drive
  );
  if (driveRunsPastStart(warnings)) {
    return { available: false, reason: "travel", warnings };
  }
  if (warnings.length === 0) return { available: true, warnings: [] };
  if (input.travelPolicy === "warn") return { available: true, warnings };
  return {
    available: false,
    reason: warnings.some((warning) => warning.code === "travel_unknown")
      ? "travel_unknown"
      : "travel",
    warnings,
  };
}

export type ReadyByOption = {
  /** End time. This is the client's ready-by. */
  time: string;
  startTime: string;
  available: boolean;
};

/** Every end time on the working-hours grid, including ones that are booked or blocked. */
export function listReadyByOptions(
  input: Omit<AssessStartInput, "startTime">
): ReadyByOption[] {
  const open = parseClock(input.schedule.start);
  const close = parseClock(input.schedule.end);
  const options: ReadyByOption[] = [];
  for (
    let minute = open;
    minute + input.durationMinutes <= close &&
    minute + input.durationMinutes <= MINUTES_PER_DAY;
    minute += input.schedule.interval_minutes
  ) {
    const startTime = formatClock(minute);
    const assessment = assessStart({ ...input, startTime });
    options.push({
      time: formatClock(minute + input.durationMinutes),
      startTime,
      available: assessment.available,
    });
  }
  return options;
}

/** Start times inside working hours that the engine still allows. */
export function listAvailableStarts(
  input: Omit<AssessStartInput, "startTime">
): string[] {
  const open = parseClock(input.schedule.start);
  const close = parseClock(input.schedule.end);
  const starts: string[] = [];
  for (
    let minute = open;
    minute + input.durationMinutes <= close &&
    minute + input.durationMinutes <= MINUTES_PER_DAY;
    minute += input.schedule.interval_minutes
  ) {
    const assessment = assessStart({
      ...input,
      startTime: formatClock(minute),
    });
    if (assessment.available) starts.push(formatClock(minute));
  }
  return starts;
}

export function expandBlockAround(
  block: TimeBlockSpan,
  dateKey: string
): BusyInterval[] {
  return [-1, 0, 1]
    .map((offset) => expandBlockOnDate(block, shiftDateKey(dateKey, offset)))
    .filter((interval): interval is BusyInterval => interval !== null);
}

/** Runs `fn` one at a time so a check-then-insert cannot interleave. */
export function createSerialQueue() {
  let tail: Promise<void> = Promise.resolve();
  return {
    async run<T>(fn: () => Promise<T>): Promise<T> {
      const previous = tail;
      let release: () => void = () => {};
      tail = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;
      try {
        return await fn();
      } finally {
        release();
      }
    },
  };
}

export async function bookIfFree(
  ranges: Array<{ absStart: number; absEnd: number }>,
  next: { absStart: number; absEnd: number },
  queue: ReturnType<typeof createSerialQueue>
): Promise<boolean> {
  return queue.run(async () => {
    if (ranges.some((range) => rangesOverlap(range, next))) return false;
    ranges.push(next);
    return true;
  });
}
