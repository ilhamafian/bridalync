/**
 * Session duration + "ready by" options.
 *
 * The stylist says how long a session usually takes (`session_duration_hours`,
 * whole or half hours). A client who books a slot can only be ready once the
 * stylist has had that long: the earliest is the slot start + duration, the
 * latest is the slot end + duration (the stylist may start as late as the slot
 * end). Options are offered every 30 minutes.
 */

export const DEFAULT_SESSION_DURATION_HOURS = 2;
export const MIN_SESSION_DURATION_HOURS = 0.5;
export const MAX_SESSION_DURATION_HOURS = 12;
export const READY_BY_STEP_MINUTES = 30;

type SlotRange = { startTime: string; endTime: string };

function toMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function toHhmm(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** Whether the value is a whole or half hour within the allowed range. */
export function isValidSessionDurationHours(value: number): boolean {
  return (
    Number.isFinite(value) &&
    value >= MIN_SESSION_DURATION_HOURS &&
    value <= MAX_SESSION_DURATION_HOURS &&
    Number.isInteger(value * 2)
  );
}

/** The stylist's session duration in hours; missing/invalid = 2. */
export function getSessionDurationHours(
  settings: { session_duration_hours?: number | null } | null | undefined
): number {
  const value = settings?.session_duration_hours;
  return typeof value === "number" && isValidSessionDurationHours(value)
    ? value
    : DEFAULT_SESSION_DURATION_HOURS;
}

/**
 * "Ready by" times (HH:mm) a client can pick for a slot: slot start + duration
 * up to slot end + duration, every 30 minutes. Times past midnight are dropped.
 */
export function getReadyByOptions(
  slot: SlotRange | null | undefined,
  durationHours: number
): string[] {
  if (!slot) return [];
  const start = toMinutes(slot.startTime);
  const end = toMinutes(slot.endTime);
  if (start === null || end === null) return [];
  const duration = Math.round(durationHours * 60);
  const earliest = start + duration;
  const latest = end + duration;
  const options: string[] = [];
  for (
    let minutes = earliest;
    minutes <= latest && minutes < 24 * 60;
    minutes += READY_BY_STEP_MINUTES
  ) {
    options.push(toHhmm(minutes));
  }
  return options;
}

/** Whether a ready-by time is one of the offered options for the slot. */
export function isReadyByAllowed(
  slot: SlotRange | null | undefined,
  readyBy: string,
  durationHours: number
): boolean {
  return getReadyByOptions(slot, durationHours).includes(readyBy);
}

/**
 * First pair of slots where one starts exactly when another ends
 * (06:00–08:00 then 08:00–10:00). Slots need a gap between them.
 */
export function findTouchingSlots(
  slots: SlotRange[]
): [SlotRange, SlotRange] | null {
  for (const first of slots) {
    for (const second of slots) {
      if (first !== second && first.endTime === second.startTime) {
        return [first, second];
      }
    }
  }
  return null;
}

export function touchingSlotsMessage([first, second]: [
  SlotRange,
  SlotRange,
]): string {
  return `A slot can't start when another ends. ${second.startTime} – ${second.endTime} starts right when ${first.startTime} – ${first.endTime} ends. Leave a gap between them.`;
}
