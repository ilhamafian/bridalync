"use client";

import Link from "next/link";
import {
  IconCheck,
  IconClock,
  IconHourglassHigh,
  IconMapPin,
} from "@tabler/icons-react";

import { NavigateButton } from "@/components/dashboard/NavigateButton";
import { cn } from "@/lib/utils";
import { getFirstName, type ScheduleItem } from "@/utils/dashboard";
import { detailedPlaceName } from "@/utils/session";

export type DayTimelineSession = {
  key: string;
  startTime: string;
  endTime: string;
  /** Client first name. */
  title: string;
  /** "Nikah session". */
  sessionLabel: string | null;
  /** Venue and area, "Ghazi House, Hulu Langat". */
  locationLabel: string | null;
  /** When the client needs to be done (HH:mm). */
  readyBy?: string;
  href?: string;
  /** The session happening right now. */
  active?: boolean;
  /** The session has already finished. */
  completed?: boolean;
  navigate?: { lat: number; lng: number; disabled?: boolean };
};

export type DayTimelineRow = {
  kind: "session";
  session: DayTimelineSession;
};

function formatHourMinute(hhmm: string): string {
  const [hourRaw, minuteRaw] = hhmm.split(":");
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);

  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return hhmm;

  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")}`;
}

function formatPeriod(hhmm: string): string {
  const hour = Number(hhmm.split(":")[0]);
  if (!Number.isFinite(hour)) return "";

  return hour >= 12 ? "PM" : "AM";
}

function formatClockLabel(hhmm: string): string {
  return `${formatHourMinute(hhmm)} ${formatPeriod(hhmm)}`;
}

/** "9:00 – 11:00 AM", or "11:00 AM – 1:00 PM" when it crosses noon. */
function formatSlotRange(startTime: string, endTime: string): string {
  if (formatPeriod(startTime) === formatPeriod(endTime)) {
    return `${formatHourMinute(startTime)} – ${formatClockLabel(endTime)}`;
  }

  return `${formatClockLabel(startTime)} – ${formatClockLabel(endTime)}`;
}

export function sessionLabel(sessionName: string): string | null {
  const session = sessionName.trim();

  if (!session) return null;

  return /session$/i.test(session) ? session : `${session} session`;
}

export function scheduleItemsToTimelineRows(
  items: ScheduleItem[]
): DayTimelineRow[] {
  return items.map((item) => ({
    kind: "session",
    session: {
      key: `${item.bookingId}-${item.sessionIndex}`,
      startTime: item.startTime,
      endTime: item.endTime,
      title: getFirstName(item.clientName),
      sessionLabel: sessionLabel(item.sessionName),
      locationLabel: detailedPlaceName(item.location),
      readyBy: item.readyBy,
      active: item.scheduleStatus === "in_progress",
      completed: item.scheduleStatus === "completed",
      href: `/dashboard/bookings/${encodeURIComponent(item.bookingId)}`,
      navigate: {
        lat: item.location?.lat ?? 0,
        lng: item.location?.lng ?? 0,
        disabled: !item.location?.navigable,
      },
    },
  }));
}

/** Distance from the top of a row to the bottom edge of its dot. */
const DOT_BOTTOM = "1.375rem";
/** Gap between rows (the row's bottom padding). */
const ROW_GAP = "0.75rem";

function SessionRow({
  session,
  isLast,
}: {
  session: DayTimelineSession;
  isLast: boolean;
}) {
  const { active, completed } = session;

  return (
    <div
      className={cn(
        "relative grid grid-cols-[3rem_0.75rem_minmax(0,1fr)] gap-2.5",
        !isLast && "pb-3"
      )}
    >
      {/* Time */}
      <div className="flex flex-col items-end pt-2.5">
        <span
          className={cn(
            "text-base font-semibold leading-none tabular-nums",
            completed ? "text-muted-foreground" : "text-foreground"
          )}
        >
          {formatHourMinute(session.startTime)}
        </span>
        <span className="mt-1 text-[10px] font-medium text-muted-foreground">
          {formatPeriod(session.startTime)}
        </span>
      </div>

      {/* Timeline: the line runs from this dot to the next one */}
      <div className="relative flex justify-center">
        {!isLast && (
          <span
            aria-hidden
            className={cn(
              "absolute w-px",
              active ? "bg-primary/40" : "bg-border"
            )}
            style={{
              top: DOT_BOTTOM,
              bottom: `calc(-1 * ${ROW_GAP})`,
            }}
          />
        )}

        <span
          className={cn(
            "relative z-10 mt-3 size-2.5 rounded-full",
            active
              ? "bg-primary ring-4 ring-primary/20"
              : "bg-muted-foreground/40"
          )}
        />
      </div>

      {/* Booking details */}
      <div
        className={cn(
          "relative min-w-0 rounded-lg px-3 py-2.5",
          active
            ? "bg-primary text-primary-foreground shadow-sm"
            : "bg-white/30 dark:bg-white/[0.04]",
          completed && "opacity-70",
          session.href &&
            (active
              ? "transition-colors hover:bg-primary/90"
              : "transition-colors hover:bg-white/50 dark:hover:bg-white/[0.08]")
        )}
      >
        {session.href && (
          <Link
            href={session.href}
            scroll={false}
            className="absolute inset-0 z-0 rounded-[inherit]"
            aria-label={`View booking: ${session.title}`}
          />
        )}

        {/* Who + what, with Navigate beside it */}
        <div className="relative flex items-start justify-between gap-2">
          <div className="pointer-events-none min-w-0">
            <div className="flex min-w-0 items-center gap-1.5">
              <p className="truncate text-sm font-semibold leading-snug">
                {session.title}
              </p>
              {active && (
                <span className="shrink-0 rounded-full bg-white/20 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide">
                  Now
                </span>
              )}
              {completed && (
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-px text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                  <IconCheck className="size-3" aria-hidden />
                  Completed
                </span>
              )}
            </div>
            {session.sessionLabel && (
              <p
                className={cn(
                  "truncate text-xs font-medium",
                  active
                    ? "text-primary-foreground/85"
                    : "text-foreground/70"
                )}
              >
                {session.sessionLabel}
              </p>
            )}
          </div>

          {session.navigate && !completed && (
            <NavigateButton
              lat={session.navigate.lat}
              lng={session.navigate.lng}
              disabled={session.navigate.disabled}
              className={cn(
                "relative z-10 h-7 min-h-0 flex-none gap-1 rounded-md px-2 text-[11px] [&_svg]:size-3.5",
                active &&
                  "bg-white text-primary hover:bg-white/90 disabled:bg-white/40 disabled:text-primary-foreground"
              )}
            />
          )}
        </div>

        {/* Where */}
        {session.locationLabel && (
          <p
            className={cn(
              "pointer-events-none relative mt-2 flex min-w-0 items-center gap-1 text-xs",
              active ? "text-primary-foreground" : "text-foreground/80"
            )}
          >
            <IconMapPin
              className={cn(
                "size-3.5 shrink-0",
                active ? "opacity-80" : "text-muted-foreground"
              )}
              aria-hidden
            />
            <span className="truncate">{session.locationLabel}</span>
          </p>
        )}

        {/* Slot booked + ready by */}
        <div
          className={cn(
            "pointer-events-none relative mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]",
            active ? "text-primary-foreground/75" : "text-muted-foreground"
          )}
        >
          <span className="inline-flex items-center gap-1">
            <IconClock className="size-3" aria-hidden />
            <span className="tabular-nums">
              {formatSlotRange(session.startTime, session.endTime)}
            </span>
          </span>
          {session.readyBy && (
            <span className="inline-flex items-center gap-1">
              <IconHourglassHigh className="size-3" aria-hidden />
              <span>
                Ready by{" "}
                <span className="font-medium tabular-nums">
                  {formatClockLabel(session.readyBy)}
                </span>
              </span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

export function DayTimeline({
  rows,
  className,
}: {
  rows: DayTimelineRow[];
  className?: string;
}) {
  if (rows.length === 0) return null;

  return (
    <div className={cn("flex flex-col", className)}>
      {rows.map((row, index) => (
        <SessionRow
          key={row.session.key}
          session={row.session}
          isLast={index === rows.length - 1}
        />
      ))}
    </div>
  );
}
