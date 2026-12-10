export type SessionTravelSource =
  | "previous"
  | "base"
  | "same_place"
  | "at_base"
  | "none";

/** Drive into one session, for the stylist reviewing a booking request. */
export type SessionTravelEstimate = {
  index: number;
  source: SessionTravelSource;
  /** Minutes on the road. Null when the drive could not be estimated. */
  driveMinutes: number | null;
  /** Clock time if they leave when the previous stop ends. */
  arriveAt: string | null;
  arrivesNextDay: boolean;
  /** Latest departure that still reaches the session start. */
  leaveBy: string | null;
  leavesPreviousDay: boolean;
  /** Session start. The time they need to be there. */
  arriveBy: string;
  bufferMinutes: number;
  /** Minutes between the estimated arrival and the session start. Negative means late. */
  spareMinutes: number | null;
  /** The drive from the previous booking leaves less than the travel buffer. */
  tight: boolean;
};

export function formatClockLabel(hhmm: string): string {
  const [hourRaw, minuteRaw] = hhmm.split(":");
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return hhmm;
  const period = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 || 12;
  return `${displayHour}:${String(minute).padStart(2, "0")} ${period}`;
}

export function formatDuration(minutes: number): string {
  const whole = Math.max(0, Math.round(minutes));
  if (whole < 60) return `${whole} min`;
  const hours = Math.floor(whole / 60);
  const mins = whole % 60;
  const hourLabel = hours === 1 ? "1 hr" : `${hours} hr`;
  return mins === 0 ? hourLabel : `${hourLabel} ${mins} min`;
}

export function describeSessionTravel(estimate: SessionTravelEstimate): {
  summary: string | null;
  warning: string | null;
} {
  const arriveBy = formatClockLabel(estimate.arriveBy);
  const leaveBy = estimate.leaveBy
    ? `${formatClockLabel(estimate.leaveBy)}${estimate.leavesPreviousDay ? " the day before" : ""}`
    : null;
  const arriveAt = estimate.arriveAt
    ? `${formatClockLabel(estimate.arriveAt)}${estimate.arrivesNextDay ? " the next day" : ""}`
    : null;
  const leaveAndArrive = leaveBy
    ? `Leave by ${leaveBy} and arrive by ${arriveBy}.`
    : `Arrive by ${arriveBy}.`;

  if (estimate.source === "none") return { summary: null, warning: null };
  if (estimate.source === "at_base") {
    return {
      summary: `This session is at your place. ${leaveAndArrive}`,
      warning: null,
    };
  }
  if (estimate.source === "same_place") {
    return {
      summary: `Same place as the previous booking. ${leaveAndArrive}`,
      warning: null,
    };
  }
  if (estimate.source === "base") {
    if (estimate.driveMinutes == null) {
      return {
        summary: `Travel time from your place couldn't be estimated. ${leaveAndArrive}`,
        warning: null,
      };
    }
    return {
      summary: `About ${formatDuration(estimate.driveMinutes)} from your place. ${leaveAndArrive}`,
      warning: null,
    };
  }
  if (estimate.driveMinutes == null || !arriveAt) {
    return {
      summary: "Travel time from the previous booking couldn't be estimated.",
      warning: "The drive might use your travel gap.",
    };
  }
  const summary = `About ${formatDuration(estimate.driveMinutes)} from the previous booking. ${leaveAndArrive}`;
  if (!estimate.tight || estimate.spareMinutes == null) {
    return { summary, warning: null };
  }
  if (estimate.spareMinutes < 0) {
    return {
      summary,
      warning: `That drive runs past the start. You'd arrive around ${arriveAt} for a ${arriveBy} session.`,
    };
  }
  if (estimate.spareMinutes === 0) {
    return {
      summary,
      warning: `That drive uses your travel gap. You'd arrive as the ${arriveBy} session starts, and the gap is ${formatDuration(estimate.bufferMinutes)}.`,
    };
  }
  return {
    summary,
    warning: `That drive uses your travel gap. You'd have ${formatDuration(estimate.spareMinutes)} before the ${arriveBy} start, and the gap is ${formatDuration(estimate.bufferMinutes)}.`,
  };
}
