import type { SchedulingMode } from "@/schemas/userSchema";

export type { SchedulingMode };
import {
  clockFromDuration,
  formatClock,
  parseClock,
} from "@/utils/booking/schedule";

/** Missing, null, and `"slot"` stay on listed time slots. */
export function getSchedulingMode(user: {
  scheduling?: SchedulingMode | null;
}): SchedulingMode {
  return user.scheduling === "dynamic" ? "dynamic" : "slot";
}

/**
 * Dynamic scheduling moves the session so it ends at ready-by.
 * Slot scheduling and legacy bookings keep the time the client submitted.
 * Returns null when the submitted slot should be stored as-is.
 */
export function quotedSessionTimeSlot(input: {
  scheduling: SchedulingMode;
  legacy: boolean;
  startTime: string;
  endTime: string;
  readyBy?: string | null;
  minutes: number;
}): { startTime: string; endTime: string; endsNextDay: boolean } | null {
  if (input.scheduling !== "dynamic" || input.legacy) return null;
  const readyByMinutes = input.readyBy ? parseClock(input.readyBy) : null;
  const startFromReadyBy =
    readyByMinutes != null ? readyByMinutes - input.minutes : null;
  const clock =
    startFromReadyBy != null && startFromReadyBy >= 0
      ? clockFromDuration(formatClock(startFromReadyBy), input.minutes)
      : clockFromDuration(input.startTime, input.minutes);
  return {
    startTime: clock.startTime,
    endTime: clock.endTime,
    endsNextDay: clock.ends_next_day,
  };
}
