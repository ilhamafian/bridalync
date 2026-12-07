"use client";

import { SettingsCard, SettingsList } from "@/components/dashboard/GlassCard";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { IconBrandApple, IconCalendarEvent } from "@tabler/icons-react";

import { EmptyCard } from "@/components/dashboard/DashboardHome";
import {
  IconBadge,
  RowText,
  SettingsFeedback,
  SettingsSection,
  settingsRowClassName,
} from "@/components/dashboard/settings/SettingsUi";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import type { AppleCalendarPreviewEvent } from "@/utils/apple/types";
import { appleCalendarWindow } from "@/utils/apple/window";
import {
  isAppleCalendarConnected,
  listAppleCalendarEvents,
  openAppleCalendarSettings,
  pluginErrorCode,
  readAppleCalendarStatus,
  reconcileAppleCalendar,
  requestAppleCalendarAccess,
  setAppleCalendarConnected,
} from "@/utils/apple/iosCalendar";
import type { SerializedBooking } from "@/utils/booking/serializeBooking";

type PreviewResponse = {
  events?: AppleCalendarPreviewEvent[];
  error?: string;
};

type ImportResponse = {
  imported?: SerializedBooking[];
  error?: string;
};

const REBUILD_MESSAGE =
  "Rebuild the iOS app in Xcode, then connect Apple Calendar again.";

function messageFrom(error: unknown, fallback: string) {
  if (pluginErrorCode(error) === "UNIMPLEMENTED") return REBUILD_MESSAGE;
  return error instanceof Error && error.message ? error.message : fallback;
}

export function AppleCalendarSettings() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [denied, setDenied] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [events, setEvents] = useState<AppleCalendarPreviewEvent[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const importable = useMemo(
    () => events.filter((event) => !event.alreadyImported && !event.conflict),
    [events]
  );
  const selectedCount = selectedIds.size;
  const allSelected =
    importable.length > 0 && importable.every((event) => selectedIds.has(event.id));

  const loadPreview = useCallback(async () => {
    const range = appleCalendarWindow();
    const listed = await listAppleCalendarEvents(range);
    if (listed.length === 0) {
      setEvents([]);
      setSelectedIds(new Set());
      return;
    }

    const response = await fetch("/api/apple/calendar/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ events: listed }),
    });
    const data = (await response.json().catch(() => ({}))) as PreviewResponse;
    if (!response.ok) {
      throw new Error(
        typeof data.error === "string" ? data.error : "Could not load Apple Calendar events."
      );
    }

    const next = data.events ?? [];
    setEvents(next);
    setSelectedIds(
      new Set(
        next
          .filter((event) => !event.alreadyImported && !event.conflict)
          .map((event) => event.id)
      )
    );
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const status = await readAppleCalendarStatus();
        if (cancelled) return;
        const allowed = status === "authorized" && isAppleCalendarConnected();
        if (isAppleCalendarConnected() && status !== "authorized") {
          setAppleCalendarConnected(false);
        }
        setDenied(status === "denied" || status === "restricted");
        setConnected(allowed);
        if (allowed) await loadPreview();
      } catch (loadError) {
        if (!cancelled) setError(messageFrom(loadError, "Could not load Apple Calendar."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [loadPreview]);

  function toggleId(id: string, checked: boolean) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function connect() {
    setConnecting(true);
    setError(null);
    setSuccess(null);
    try {
      const status = await requestAppleCalendarAccess();
      if (status !== "authorized") {
        setDenied(status === "denied" || status === "restricted");
        setConnected(false);
        setError("Apple Calendar access was not granted.");
        return;
      }

      setAppleCalendarConnected(true);
      setDenied(false);
      setConnected(true);
      await reconcileAppleCalendar();
      await loadPreview();
      setSuccess("Confirmed bookings are on this iPhone's calendar.");
    } catch (connectError) {
      setError(messageFrom(connectError, "Could not connect Apple Calendar."));
    } finally {
      setConnecting(false);
    }
  }

  async function disconnect() {
    setDisconnecting(true);
    setError(null);
    setSuccess(null);
    setAppleCalendarConnected(false);
    setConnected(false);
    setEvents([]);
    setSelectedIds(new Set());
    setDisconnecting(false);
  }

  async function handleImport() {
    const selected = events.filter(
      (event) =>
        selectedIds.has(event.id) && !event.alreadyImported && !event.conflict
    );
    if (selected.length === 0) return;

    setImporting(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch("/api/apple/calendar/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ events: selected }),
      });
      const data = (await response.json().catch(() => ({}))) as ImportResponse;
      if (!response.ok) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : "Could not import Apple Calendar events."
        );
      }

      const count = data.imported?.length ?? 0;
      setSuccess(count === 1 ? "1 booking imported." : `${count} bookings imported.`);
      await loadPreview();
      if (count > 0) router.refresh();
    } catch (importError) {
      setError(messageFrom(importError, "Could not import Apple Calendar events."));
    } finally {
      setImporting(false);
    }
  }

  if (loading) {
    return (
      <SettingsCard className={cn("flex-row items-center text-muted-foreground")}>
        <Spinner />
        Loading Apple Calendar…
      </SettingsCard>
    );
  }

  if (!connected) {
    return (
      <div className="flex flex-col gap-4">
        <SettingsSection title="Connect">
          <SettingsCard className={cn("flex-row items-start")}>
            <IconBadge icon={IconBrandApple} />
            <p className="text-sm text-muted-foreground">
              Connect Apple Calendar to add confirmed bookings to this iPhone
              while the app is open, and to import titled events as bookings.
              All-day and repeating events are skipped.
            </p>
          </SettingsCard>
        </SettingsSection>
        <SettingsFeedback error={error} />
        {denied ? (
          <Button
            type="button"
            size="lg"
            variant="outline"
            className="min-h-11"
            onClick={() => {
              void openAppleCalendarSettings().catch((settingsError) => {
                setError(messageFrom(settingsError, "Could not open Settings."));
              });
            }}
          >
            Open Settings
          </Button>
        ) : null}
        <Button
          type="button"
          size="lg"
          className="min-h-11"
          disabled={connecting}
          onClick={() => {
            void connect();
          }}
        >
          <IconBrandApple data-icon="inline-start" />
          {connecting ? "Connecting…" : "Connect Apple Calendar"}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <SettingsSection title="Connection">
        <SettingsList>
          <div className={settingsRowClassName}>
            <IconBadge icon={IconBrandApple} />
            <RowText
              title="Apple Calendar"
              description="Confirmed bookings are added to this iPhone's calendar while the app is open."
            />
          </div>
        </SettingsList>
      </SettingsSection>

      <SettingsSection
        title="Events"
        action={
          importable.length > 0 ? (
            <button
              type="button"
              className="text-sm font-medium text-primary hover:underline"
              onClick={() =>
                setSelectedIds(
                  allSelected
                    ? new Set()
                    : new Set(importable.map((event) => event.id))
                )
              }
            >
              {allSelected ? "Deselect all" : "Select all"}
            </button>
          ) : null
        }
      >
        {events.length === 0 ? (
          <EmptyCard>No one-off timed events found to import.</EmptyCard>
        ) : (
          <SettingsList>
            {events.map((event) => {
              const disabled = event.alreadyImported || event.conflict;
              const status = event.alreadyImported
                ? " · Already imported"
                : event.conflict
                  ? " · Conflicts with a booking"
                  : "";
              return (
                <label
                  key={event.id}
                  className={cn(
                    settingsRowClassName,
                    disabled
                      ? "cursor-not-allowed opacity-60 hover:bg-transparent dark:hover:bg-transparent"
                      : "cursor-pointer"
                  )}
                >
                  <IconBadge icon={IconCalendarEvent} />
                  <RowText
                    title={event.title}
                    description={`${event.dateLabel} · ${event.timeLabel}${status}`}
                  />
                  <Checkbox
                    checked={selectedIds.has(event.id)}
                    disabled={disabled}
                    onCheckedChange={(value) => toggleId(event.id, value === true)}
                    aria-label={`Import ${event.title}`}
                  />
                </label>
              );
            })}
          </SettingsList>
        )}
        <p className="text-xs text-muted-foreground">
          Each selected event becomes a confirmed booking. Location is left
          empty so you can add it from Bookings. All-day and repeating events
          are skipped.
        </p>
      </SettingsSection>

      <SettingsFeedback error={error} success={success} />
      <Button
        type="button"
        size="lg"
        className="min-h-11"
        disabled={importing || selectedCount === 0}
        onClick={() => void handleImport()}
      >
        {importing
          ? "Importing…"
          : selectedCount > 0
            ? `Import ${selectedCount} ${selectedCount === 1 ? "event" : "events"}`
            : "Import events"}
      </Button>
      <Button
        type="button"
        size="lg"
        variant="ghost"
        className="min-h-11 text-destructive hover:text-destructive"
        disabled={importing || disconnecting}
        onClick={() => void disconnect()}
      >
        {disconnecting ? "Disconnecting…" : "Disconnect Apple Calendar"}
      </Button>
    </div>
  );
}
