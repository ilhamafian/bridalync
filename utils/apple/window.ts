import { toDateKey } from "@/utils/booking/availability";

/** Today through the start of the year after next, in the booking timezone. */
export function appleCalendarWindow(now = new Date()) {
  const todayKey = toDateKey(now);
  const [year] = todayKey.split("-").map(Number);
  const start = new Date(`${todayKey}T00:00:00+08:00`);
  const end = new Date(year + 2, 0, 1);
  return {
    start: start.toISOString(),
    end: end.toISOString(),
    todayKey,
  };
}
