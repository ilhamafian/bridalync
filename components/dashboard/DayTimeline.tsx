"use client";

import Link from "next/link";

import { NavigateButton } from "@/components/dashboard/NavigateButton";
import { cn } from "@/lib/utils";
import { getFirstName, type ScheduleItem } from "@/utils/dashboard";
import { shortPlaceName } from "@/utils/session";

export type DayTimelineSession = {
  key: string;
  startTime: string;
  endTime: string;
  title: string;
  locationLabel: string | null;
  href?: string;
  highlighted?: boolean;
  navigate?: { lat: number; lng: number; disabled?: boolean };
};

export type DayTimelineRow = { kind: "session"; session: DayTimelineSession };

function formatHourMinute(hhmm: string): string {
  const [hourRaw, minuteRaw] = hhmm.split(":");
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return hhmm;
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")}`;
}

function formatClockLabel(hhmm: string): string {
  const [hourRaw, minuteRaw] = hhmm.split(":");
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return hhmm;
  const period = hour >= 12 ? "PM" : "AM";
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${period}`;
}

export function sessionTimelineTitle(clientName: string, sessionName: string) {
  const first = getFirstName(clientName);
  const session = sessionName.trim();
  if (!session) return first;
  const label = /session$/i.test(session) ? session : `${session} session`;
  return `${first} · ${label}`;
}

export function scheduleItemsToTimelineRows(items: ScheduleItem[]): DayTimelineRow[] {
  return items.map((item) => ({
    kind: "session",
    session: {
      key: `${item.bookingId}-${item.sessionIndex}`,
      startTime: item.startTime,
      endTime: item.endTime,
      title: sessionTimelineTitle(item.clientName, item.sessionName),
      locationLabel: shortPlaceName(item.location),
      href: `/dashboard/bookings/${encodeURIComponent(item.bookingId)}`,
      navigate: {
        lat: item.location?.lat ?? 0,
        lng: item.location?.lng ?? 0,
        disabled: !item.location?.navigable,
      },
    },
  }));
}

function SessionRow({ session }: { session: DayTimelineSession }) {
  return (
    <div className="flex items-start gap-3">
      <p className="w-14 shrink-0 pt-2.5 text-right text-lg font-semibold tabular-nums leading-none">
        {formatHourMinute(session.startTime)}
      </p>
      <div
        className={cn(
          "relative min-w-0 flex-1 rounded-xl px-3 py-2.5",
          session.highlighted
            ? "bg-primary text-primary-foreground shadow-sm"
            : "bg-white/40 dark:bg-white/5",
          session.href &&
            (session.highlighted
              ? "transition-opacity hover:opacity-95"
              : "transition-colors hover:bg-white/55 dark:hover:bg-white/10")
        )}
      >
        {session.href ? (
          <Link
            href={session.href}
            scroll={false}
            className="absolute inset-0 rounded-[inherit]"
            aria-label={`View booking: ${session.title}`}
          />
        ) : null}
        <div className="pointer-events-none relative">
          <p className="truncate text-sm font-semibold">{session.title}</p>
          <p
            className={cn(
              "truncate text-xs",
              session.highlighted
                ? "text-primary-foreground/80"
                : "text-muted-foreground"
            )}
          >
            {session.locationLabel ? `${session.locationLabel} · ` : null}
            Until {formatClockLabel(session.endTime)}
          </p>
        </div>
        {session.navigate ? (
          <div className="relative mt-2.5 flex justify-end">
            <NavigateButton
              lat={session.navigate.lat}
              lng={session.navigate.lng}
              disabled={session.navigate.disabled}
              className="flex-none px-4"
            />
          </div>
        ) : null}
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
    <div className={cn("flex flex-col gap-3", className)}>
      {rows.map((row) => (
        <SessionRow key={row.session.key} session={row.session} />
      ))}
    </div>
  );
}
