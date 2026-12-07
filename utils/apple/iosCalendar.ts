import { Capacitor, registerPlugin } from "@capacitor/core";

import type {
  AppleCalendarDeviceEvent,
  AppleCalendarSyncEvent,
} from "@/utils/apple/types";
import { isIosShell } from "@/utils/auth/ios-native";

const STORAGE_KEY = "bridalync.appleCalendar";

type CalendarStatus = "authorized" | "denied" | "notDetermined" | "restricted";

type NativeCalendarPlugin = {
  authorizationStatus(): Promise<{ status?: string }>;
  requestAccess(): Promise<{ status?: string }>;
  openSettings(): Promise<{ ok?: boolean }>;
  upsertEvents(options: {
    events: AppleCalendarSyncEvent[];
    start: string;
    end: string;
  }): Promise<{ ok?: boolean }>;
  deleteMissing(options: {
    keys: string[];
    start: string;
    end: string;
  }): Promise<{ ok?: boolean }>;
  listEvents(options: {
    start: string;
    end: string;
  }): Promise<{ events?: AppleCalendarDeviceEvent[] }>;
};

const nativeCalendar = (() => {
  const cached = (globalThis as { __bridalyncNativeCalendar?: NativeCalendarPlugin })
    .__bridalyncNativeCalendar;
  if (cached) return cached;
  const plugin = registerPlugin<NativeCalendarPlugin>("NativeCalendar");
  (
    globalThis as { __bridalyncNativeCalendar?: NativeCalendarPlugin }
  ).__bridalyncNativeCalendar = plugin;
  return plugin;
})();

function calendarStatus(value: string | undefined): CalendarStatus {
  if (
    value === "authorized" ||
    value === "denied" ||
    value === "notDetermined" ||
    value === "restricted"
  ) {
    return value;
  }
  return "denied";
}

export function pluginErrorCode(error: unknown) {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return "";
}

export function isAppleCalendarConnected() {
  try {
    return localStorage.getItem(STORAGE_KEY) === "connected";
  } catch {
    return false;
  }
}

export function setAppleCalendarConnected(connected: boolean) {
  try {
    if (connected) localStorage.setItem(STORAGE_KEY, "connected");
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Private mode can block storage. Sync still runs for this page view.
  }
}

export async function readAppleCalendarStatus() {
  const result = await nativeCalendar.authorizationStatus();
  return calendarStatus(result.status);
}

export async function requestAppleCalendarAccess() {
  const result = await nativeCalendar.requestAccess();
  return calendarStatus(result.status);
}

export function openAppleCalendarSettings() {
  return nativeCalendar.openSettings();
}

export async function listAppleCalendarEvents(range: {
  start: string;
  end: string;
}) {
  const result = await nativeCalendar.listEvents(range);
  return result.events ?? [];
}

/** Writes the current sync plan into the device calendar. No-op off iOS or when disconnected. */
export async function reconcileAppleCalendar() {
  if (!isIosShell() || !isAppleCalendarConnected()) return;
  if (!Capacitor.isNativePlatform()) return;

  const status = await readAppleCalendarStatus();
  if (status !== "authorized") {
    setAppleCalendarConnected(false);
    return;
  }

  const response = await fetch("/api/apple/calendar/sync-plan");
  const data = (await response.json().catch(() => ({}))) as {
    events?: AppleCalendarSyncEvent[];
    rangeStart?: string;
    rangeEnd?: string;
    error?: unknown;
  };
  if (!response.ok || !data.rangeStart || !data.rangeEnd) {
    const message =
      typeof data.error === "string" ? data.error : "Could not sync Apple Calendar.";
    throw new Error(message);
  }

  const events = data.events ?? [];
  await nativeCalendar.upsertEvents({
    events,
    start: data.rangeStart,
    end: data.rangeEnd,
  });
  await nativeCalendar.deleteMissing({
    keys: events.map((event) => event.key),
    start: data.rangeStart,
    end: data.rangeEnd,
  });
}
