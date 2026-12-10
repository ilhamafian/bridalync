"use client";

import { cn } from "@/lib/utils";

export type DurationParts = {
  hours: string;
  minutes: string;
};

export const EMPTY_DURATION_PARTS: DurationParts = {
  hours: "",
  minutes: "",
};

export function minutesToDurationParts(
  totalMinutes?: number | null
): DurationParts {
  if (typeof totalMinutes !== "number" || !Number.isFinite(totalMinutes)) {
    return EMPTY_DURATION_PARTS;
  }
  const safe = Math.max(0, Math.round(totalMinutes));
  return {
    hours: String(Math.floor(safe / 60)),
    minutes: String(safe % 60),
  };
}

/**
 * Returns total minutes, `undefined` when both fields are blank, or `null` when
 * invalid or outside 15 minutes – 12 hours.
 */
export function parseDurationParts(
  parts: DurationParts
): number | undefined | null {
  const hTrim = parts.hours.trim();
  const mTrim = parts.minutes.trim();
  if (!hTrim && !mTrim) return undefined;

  const hours = hTrim === "" ? 0 : Number(hTrim);
  const minutes = mTrim === "" ? 0 : Number(mTrim);
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    minutes < 0 ||
    minutes >= 60
  ) {
    return null;
  }

  const total = hours * 60 + minutes;
  if (total < 15 || total > 12 * 60) {
    return null;
  }
  return total;
}

const fieldWrapClassName = cn(
  "flex h-10 min-w-0 flex-1 items-center rounded-md border border-border bg-white/60 px-3 text-sm text-foreground dark:bg-white/5",
  "focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30"
);

const innerInputClassName =
  "h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground";

export function DurationInput({
  idPrefix,
  value,
  onChange,
  hoursPlaceholder = "0",
  minutesPlaceholder = "0",
  ariaLabelPrefix = "Duration",
  className,
}: {
  idPrefix: string;
  value: DurationParts;
  onChange: (next: DurationParts) => void;
  hoursPlaceholder?: string;
  minutesPlaceholder?: string;
  ariaLabelPrefix?: string;
  className?: string;
}) {
  return (
    <div className={cn("grid grid-cols-2 gap-2", className)}>
      <div className={fieldWrapClassName}>
        <input
          id={`${idPrefix}-hours`}
          type="number"
          inputMode="numeric"
          min="0"
          max="12"
          step="1"
          value={value.hours}
          placeholder={hoursPlaceholder}
          aria-label={`${ariaLabelPrefix} hours`}
          onChange={(event) =>
            onChange({ ...value, hours: event.target.value })
          }
          className={innerInputClassName}
        />
        <span className="shrink-0 pl-1.5 text-xs text-muted-foreground select-none">
          hr
        </span>
      </div>
      <div className={fieldWrapClassName}>
        <input
          id={`${idPrefix}-minutes`}
          type="number"
          inputMode="numeric"
          min="0"
          max="59"
          step="15"
          value={value.minutes}
          placeholder={minutesPlaceholder}
          aria-label={`${ariaLabelPrefix} minutes`}
          onChange={(event) =>
            onChange({ ...value, minutes: event.target.value })
          }
          className={innerInputClassName}
        />
        <span className="shrink-0 pl-1.5 text-xs text-muted-foreground select-none">
          min
        </span>
      </div>
    </div>
  );
}
