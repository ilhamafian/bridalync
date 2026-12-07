"use client";

import { useState, useSyncExternalStore } from "react";

import { AppleCalendarSettings } from "@/components/dashboard/settings/AppleCalendarSettings";
import { GoogleCalendarImport } from "@/components/dashboard/settings/GoogleCalendarImport";
import { cn } from "@/lib/utils";
import { isIosShell } from "@/utils/auth/ios-native";

type CalendarProvider = "google" | "apple";

function subscribeToIosShell() {
  return () => {};
}

function iosShellOnServer() {
  return false;
}

export function CalendarSyncSettings() {
  const ios = useSyncExternalStore(subscribeToIosShell, isIosShell, iosShellOnServer);
  const [provider, setProvider] = useState<CalendarProvider>("google");

  if (!ios) return <GoogleCalendarImport />;

  return (
    <div className="flex flex-col gap-4">
      <div
        role="group"
        aria-label="Calendar"
        className="grid grid-cols-2 gap-1 rounded-xl bg-white/40 p-1 dark:bg-white/10"
      >
        {(
          [
            ["google", "Google Calendar"],
            ["apple", "Apple Calendar"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={provider === value}
            className={cn(
              "min-h-11 rounded-lg px-3 text-sm font-medium",
              provider === value
                ? "bg-white text-foreground shadow-sm dark:bg-white/15"
                : "text-muted-foreground"
            )}
            onClick={() => setProvider(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {provider === "google" ? <GoogleCalendarImport /> : <AppleCalendarSettings />}
    </div>
  );
}
