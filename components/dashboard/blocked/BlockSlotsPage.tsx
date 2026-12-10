"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { BackButton } from "@/components/dashboard/BackButton";
import { LocationMapPicker, MapsProvider } from "@/components/LocationMapPicker";
import { SettingsFeedback, SettingsSection } from "@/components/dashboard/settings/SettingsUi";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Address } from "@/schemas/addressSchema";
import { formatClock, klParts } from "@/utils/booking/schedule";
import type { TimeBlockItem } from "@/utils/dashboardShell";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function fieldsFromBlock(block: TimeBlockItem | undefined) {
  if (!block) {
    return {
      title: "",
      type: "unavailable" as const,
      date: "",
      start: "09:00",
      end: "10:00",
      location: null as Address | null,
      repeat: "none" as const,
      weekdays: [] as number[],
      until: "",
    };
  }
  const start = klParts(new Date(block.start));
  const end = klParts(new Date(block.end));
  return {
    title: block.title,
    type: block.type,
    date: start.dateKey,
    start: formatClock(start.minutes),
    end: formatClock(end.minutes),
    location: block.location ?? null,
    repeat: block.recurrence?.frequency ?? ("none" as const),
    weekdays: block.recurrence?.weekdays ?? [],
    until: block.recurrence?.until ?? "",
  };
}

export function BlockSlotsPage({
  timeBlocks,
  onTimeBlocksChange,
}: {
  timeBlocks: TimeBlockItem[];
  onTimeBlocksChange: (blocks: TimeBlockItem[]) => void;
}) {
  const router = useRouter();
  const editingId = useSearchParams().get("block");
  const existing = useMemo(
    () => timeBlocks.find((block) => block._id === editingId),
    [editingId, timeBlocks]
  );
  const initial = useMemo(() => fieldsFromBlock(existing), [existing]);
  const [title, setTitle] = useState(initial.title);
  const [type, setType] = useState<"unavailable" | "travel">(initial.type);
  const [date, setDate] = useState(initial.date);
  const [start, setStart] = useState(initial.start);
  const [end, setEnd] = useState(initial.end);
  const [location, setLocation] = useState<Address | null>(initial.location);
  const [repeat, setRepeat] = useState<"none" | "daily" | "weekly">(initial.repeat);
  const [weekdays, setWeekdays] = useState<number[]>(initial.weekdays);
  const [until, setUntil] = useState(initial.until);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTitle(initial.title);
    setType(initial.type);
    setDate(initial.date);
    setStart(initial.start);
    setEnd(initial.end);
    setLocation(initial.location);
    setRepeat(initial.repeat);
    setWeekdays(initial.weekdays);
    setUntil(initial.until);
  }, [initial]);

  async function save() {
    if (!title.trim() || !date || !start || !end) {
      setError("Add a title, date, and times.");
      return;
    }
    setSaving(true);
    setError(null);
    const body = {
      title: title.trim(),
      type,
      start: new Date(`${date}T${start}:00+08:00`).toISOString(),
      end: new Date(`${date}T${end}:00+08:00`).toISOString(),
      ...(location ? { location } : {}),
      ...(repeat === "none"
        ? {}
        : {
            recurrence: {
              frequency: repeat,
              ...(repeat === "weekly" ? { weekdays } : {}),
              ...(until ? { until } : {}),
            },
          }),
    };
    const response = await fetch(
      editingId ? `/api/time-blocks/${editingId}` : "/api/time-blocks",
      {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    );
    setSaving(false);
    if (!response.ok) {
      setError("Could not save this block.");
      return;
    }
    const saved = (await response.json()) as { time_block?: TimeBlockItem };
    if (saved.time_block) {
      onTimeBlocksChange(
        editingId
          ? timeBlocks.map((block) =>
              block._id === editingId ? saved.time_block! : block
            )
          : [...timeBlocks, saved.time_block]
      );
    }
    router.replace("/dashboard/blocked");
  }

  return (
    <MapsProvider>
      <div className="mx-auto flex w-full max-w-lg flex-col gap-6">
        <div>
          <BackButton />
          <h2 className="text-lg font-semibold">
            {editingId ? "Edit time block" : "Block time"}
          </h2>
          <p className="text-sm text-muted-foreground">
            A block keeps that time off the booking calendar. Times are Malaysia time.
          </p>
        </div>
        <SettingsSection title="Details">
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1.5">
              <Label>Title</Label>
              <Input value={title} onChange={(event) => setTitle(event.target.value)} />
            </label>
            <label className="flex flex-col gap-1.5">
              <Label>Type</Label>
              <select
                className="h-10 rounded-md border border-input bg-transparent px-3 text-sm"
                value={type}
                onChange={(event) =>
                  setType(event.target.value as "unavailable" | "travel")
                }
              >
                <option value="unavailable">Unavailable</option>
                <option value="travel">Travel</option>
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <Label>Date</Label>
              <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5">
                <Label>Start</Label>
                <Input type="time" value={start} onChange={(event) => setStart(event.target.value)} />
              </label>
              <label className="flex flex-col gap-1.5">
                <Label>End</Label>
                <Input type="time" value={end} onChange={(event) => setEnd(event.target.value)} />
              </label>
            </div>
          </div>
        </SettingsSection>
        <SettingsSection title="Place (optional)">
          <LocationMapPicker value={location} onChange={setLocation} />
        </SettingsSection>
        <SettingsSection title="Repeat (optional)">
          <div className="flex flex-col gap-3">
            <select
              className="h-10 rounded-md border border-input bg-transparent px-3 text-sm"
              value={repeat}
              onChange={(event) =>
                setRepeat(event.target.value as "none" | "daily" | "weekly")
              }
            >
              <option value="none">Does not repeat</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
            </select>
            {repeat === "weekly" ? (
              <div className="flex flex-wrap gap-2">
                {WEEKDAYS.map((label, weekday) => {
                  const on = weekdays.includes(weekday);
                  return (
                    <Button
                      key={label}
                      type="button"
                      size="sm"
                      variant={on ? "default" : "outline"}
                      onClick={() =>
                        setWeekdays((current) =>
                          on
                            ? current.filter((day) => day !== weekday)
                            : [...current, weekday]
                        )
                      }
                    >
                      {label}
                    </Button>
                  );
                })}
              </div>
            ) : null}
            {repeat !== "none" ? (
              <label className="flex flex-col gap-1.5">
                <Label>Repeat until</Label>
                <Input type="date" value={until} onChange={(event) => setUntil(event.target.value)} />
              </label>
            ) : null}
          </div>
        </SettingsSection>
        <SettingsFeedback error={error} />
        <Button type="button" disabled={saving} onClick={() => void save()}>
          {saving ? <Spinner /> : null}
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </MapsProvider>
  );
}
