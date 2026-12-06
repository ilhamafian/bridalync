"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { IconBrandGoogleMaps, IconBrandWaze, type Icon } from "@tabler/icons-react";

import { GlassRadioGroup } from "@/components/dashboard/GlassCard";
import { useNavigationPreference } from "@/components/dashboard/NavigationPreferenceProvider";
import {
  IconBadge,
  RowText,
  SettingsFeedback,
  SettingsSection,
  settingsRowClassName,
} from "@/components/dashboard/settings/SettingsUi";
import { RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";
import type { NavigationApp } from "@/schemas/settingSchema";

const OPTIONS: {
  value: NavigationApp;
  label: string;
  description: string;
  icon: Icon;
}[] = [
  {
    value: "google_maps",
    label: "Google Maps",
    description: "Directions open in Google Maps.",
    icon: IconBrandGoogleMaps,
  },
  {
    value: "waze",
    label: "Waze",
    description: "Directions open in Waze.",
    icon: IconBrandWaze,
  },
];

export function NavigationSettings() {
  const router = useRouter();
  const { app, setApp } = useNavigationPreference();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleChange(next: string) {
    if (next !== "waze" && next !== "google_maps") return;
    if (next === app || saving) return;

    const previous = app;
    setApp(next);
    setError(null);
    setSaving(true);
    try {
      const response = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ navigation_app: next }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setApp(previous);
        setError(typeof data.error === "string" ? data.error : "Failed to save.");
        return;
      }
      router.refresh();
    } catch {
      setApp(previous);
      setError("Something went wrong. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <SettingsSection title="App">
        <GlassRadioGroup
          value={app}
          onValueChange={(next) => void handleChange(next)}
          disabled={saving}
        >
          {OPTIONS.map(({ value, label, description, icon }) => (
            <label key={value} className={cn(settingsRowClassName, "cursor-pointer")}>
              <IconBadge icon={icon} />
              <RowText title={label} description={description} />
              <RadioGroupItem value={value} aria-label={label} disabled={saving} />
            </label>
          ))}
        </GlassRadioGroup>
        <SettingsFeedback error={error} />
      </SettingsSection>
    </div>
  );
}
