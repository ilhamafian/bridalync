"use client";

import Link from "next/link";
import { IconCar } from "@tabler/icons-react";

import { NavigateButton } from "@/components/dashboard/NavigateButton";
import { cn } from "@/lib/utils";
import { SLOT_HOLDING_STATUSES, toDateKey } from "@/utils/booking/availability";
import {
  formatClockLabel,
  formatDuration,
  type SessionTravelEstimate,
} from "@/utils/booking/sessionTravel";
import type { SerializedBooking } from "@/utils/booking/serializeBooking";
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

export type DayTimelineTravel = {
  toLabel: string;
  driveMinutes: number | null;
  bufferMinutes: number;
  spareMinutes: number | null;
  leaveBy: string | null;
  leavesPreviousDay: boolean;
  tight: boolean;
};

export type DayTimelineRow =
  | { kind: "session"; session: DayTimelineSession }
  | { kind: "travel"; travel: DayTimelineTravel };

function formatHourMinute(hhmm: string): string {
  const [hourRaw, minuteRaw] = hhmm.split(":");
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return hhmm;
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")}`;
}

export function sessionTimelineTitle(clientName: string, sessionName: string) {
  const first = getFirstName(clientName);
  const session = sessionName.trim();
  if (!session) return first;
  const label = /session$/i.test(session) ? session : `${session} session`;
  return `${first} · ${label}`;
}

function travelFromEstimate(
  estimate: SessionTravelEstimate | undefined,
  location:
    | Parameters<typeof shortPlaceName>[0]
    | ScheduleItem["location"]
): DayTimelineTravel | null {
  if (!estimate) return null;
  if (
    estimate.source === "none" ||
    estimate.source === "same_place" ||
    estimate.source === "at_base"
  ) {
    return null;
  }
  const toLabel = shortPlaceName(location) ?? "the next stop";
  return {
    toLabel,
    driveMinutes: estimate.driveMinutes,
    bufferMinutes: estimate.bufferMinutes,
    spareMinutes: estimate.spareMinutes,
    leaveBy: estimate.leaveBy,
    leavesPreviousDay: estimate.leavesPreviousDay,
    tight: estimate.tight,
  };
}

export function bookingToTimelineRows(
  booking: SerializedBooking,
  travel?: SessionTravelEstimate[],
  sameDayBookings?: SerializedBooking[]
): DayTimelineRow[] {
  const requestDateKeys = new Set(
    booking.sessions
      .filter((session) => session.status !== "cancelled")
      .map((session) => toDateKey(session.date))
  );

  type TimelineEntry = {
    dateKey: string;
    startTime: string;
    order: number;
    travelRow: DayTimelineTravel | null;
    session: DayTimelineSession;
  };

  const entries: TimelineEntry[] = [];

  booking.sessions.forEach((session, index) => {
    if (session.status === "cancelled") return;
    const estimate = travel?.find((item) => item.index === index);
    entries.push({
      dateKey: toDateKey(session.date),
      startTime: session.time_slot.startTime,
      order: 1,
      travelRow: travelFromEstimate(estimate, session.location),
      session: {
        key: session.client_key ?? `${booking._id}-${index}`,
        startTime: session.time_slot.startTime,
        endTime: session.time_slot.endTime,
        title: sessionTimelineTitle(booking.contact.name, session.name),
        locationLabel: shortPlaceName(session.location),
        highlighted: true,
      },
    });
  });

  for (const other of sameDayBookings ?? []) {
    if (
      other._id === booking._id ||
      !SLOT_HOLDING_STATUSES.includes(
        other.status as (typeof SLOT_HOLDING_STATUSES)[number]
      )
    ) {
      continue;
    }
    other.sessions.forEach((session, index) => {
      if (session.status === "cancelled") return;
      const dateKey = toDateKey(session.date);
      if (!requestDateKeys.has(dateKey)) return;
      entries.push({
        dateKey,
        startTime: session.time_slot.startTime,
        order: 0,
        travelRow: null,
        session: {
          key: `${other._id}-${session.client_key ?? index}`,
          startTime: session.time_slot.startTime,
          endTime: session.time_slot.endTime,
          title: sessionTimelineTitle(other.contact.name, session.name),
          locationLabel: shortPlaceName(session.location),
          href: `/dashboard/bookings/${encodeURIComponent(other._id)}`,
        },
      });
    });
  }

  entries.sort(
    (a, b) =>
      a.dateKey.localeCompare(b.dateKey) ||
      a.startTime.localeCompare(b.startTime) ||
      a.order - b.order
  );

  const rows: DayTimelineRow[] = [];
  for (const entry of entries) {
    if (entry.travelRow) rows.push({ kind: "travel", travel: entry.travelRow });
    rows.push({ kind: "session", session: entry.session });
  }
  return rows;
}

export function scheduleItemsToTimelineRows(
  items: ScheduleItem[],
  travelByBooking: Record<string, SessionTravelEstimate[]>
): DayTimelineRow[] {
  const rows: DayTimelineRow[] = [];
  for (const item of items) {
    const estimate = travelByBooking[item.bookingId]?.find(
      (entry) => entry.index === item.sessionIndex
    );
    const travelRow = travelFromEstimate(estimate, item.location);
    if (travelRow) rows.push({ kind: "travel", travel: travelRow });
    rows.push({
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
    });
  }
  return rows;
}

function formatTravelBuffer(travel: DayTimelineTravel): string {
  if (travel.tight && travel.spareMinutes != null) {
    if (travel.spareMinutes < 0) {
      return `${formatDuration(-travel.spareMinutes)} late`;
    }
    return `${formatDuration(travel.spareMinutes)} gap`;
  }
  return `${formatDuration(travel.bufferMinutes)} gap`;
}

function TravelRow({ travel }: { travel: DayTimelineTravel }) {
  const duration =
    travel.driveMinutes != null
      ? `${formatDuration(travel.driveMinutes)} drive`
      : "Drive time unknown";
  const leaveBy = travel.leaveBy
    ? `Leave by ${formatClockLabel(travel.leaveBy)}${travel.leavesPreviousDay ? " the day before" : ""}`
    : null;
  return (
    <div className="flex items-start gap-3 pl-1">
      <div className="flex w-14 shrink-0 justify-end pt-0.5">
        <IconCar className="size-4 text-muted-foreground" />
      </div>
      <div className="flex min-w-0 flex-1 items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">
            Travel to {travel.toLabel}
          </p>
          <p className="text-xs text-muted-foreground">
            {duration} · {formatTravelBuffer(travel)}
          </p>
          {leaveBy ? (
            <p className="text-xs text-muted-foreground">{leaveBy}</p>
          ) : null}
        </div>
        {travel.tight ? (
          <span className="mt-0.5 shrink-0 rounded-full border border-amber-500/45 bg-amber-500/10 px-2 py-0.5 text-[0.625rem] font-medium text-amber-800 dark:text-amber-400">
            Tight
          </span>
        ) : null}
      </div>
    </div>
  );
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
      {rows.map((row, index) =>
        row.kind === "travel" ? (
          <TravelRow
            key={`travel-${index}-${row.travel.toLabel}`}
            travel={row.travel}
          />
        ) : (
          <SessionRow key={row.session.key} session={row.session} />
        )
      )}
    </div>
  );
}
