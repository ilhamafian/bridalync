"use client";

import { useState } from "react";
import { IconCheck, IconPlus } from "@tabler/icons-react";

import { CatalogRoleChoice } from "@/components/catalog/CatalogRoleChoice";
import type { PackageItem } from "@/components/PackagesManager";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import type { PackageDayMode } from "@/schemas/packageSchema";
import type { UserRole } from "@/schemas/roleSchema";

type EventTemplate = {
  key: string;
  name: string;
  sessions: string[];
  dayMode?: PackageDayMode;
};

export const EVENT_TEMPLATES: EventTemplate[] = [
  { key: "pre-wedding", name: "Pre-Wedding", sessions: ["Pre-Wedding"] },
  { key: "merisik", name: "Merisik", sessions: ["Merisik"] },
  { key: "tunang", name: "Tunang", sessions: ["Tunang"] },
  { key: "nikah", name: "Nikah", sessions: ["Nikah"] },
  { key: "sanding", name: "Sanding", sessions: ["Sanding"] },
  { key: "bertandang", name: "Bertandang", sessions: ["Bertandang"] },
  {
    key: "nikah-sanding-touchup",
    name: "Nikah & Sanding (Touch-up Only)",
    sessions: ["Nikah", "Sanding"],
    dayMode: "same_day",
  },
  {
    key: "nikah-sanding-new",
    name: "Nikah & Sanding (New Makeup)",
    sessions: ["Nikah", "Sanding"],
    dayMode: "same_day",
  },
  {
    key: "nikah-sanding-different",
    name: "Nikah & Sanding",
    sessions: ["Nikah", "Sanding"],
    dayMode: "different_day",
  },
  { key: "bridesmaid", name: "Bridesmaid", sessions: ["Bridesmaid"] },
  { key: "brides-family", name: "Bride’s Family", sessions: ["Bride’s Family"] },
  { key: "convocation", name: "Convocation", sessions: ["Convocation"] },
  { key: "dinner", name: "Dinner", sessions: ["Dinner"] },
  { key: "hi-tea", name: "Hi-Tea", sessions: ["Hi-Tea"] },
  { key: "photoshoot", name: "Photoshoot", sessions: ["Photoshoot"] },
  { key: "others", name: "Others", sessions: ["Others"] },
];

export function EventTemplatesSheet({
  open,
  onOpenChange,
  nextOrder,
  roles = [],
  onAdded,
  onCreateCustom,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nextOrder: number;
  roles?: readonly UserRole[];
  onAdded: (added: PackageItem[]) => void;
  onCreateCustom: () => void;
}) {
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [eventRole, setEventRole] = useState<UserRole | null>(
    roles.length === 1 ? roles[0]! : null
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleKey(key: string) {
    setSelectedKeys((current) =>
      current.includes(key)
        ? current.filter((item) => item !== key)
        : [...current, key]
    );
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      setSelectedKeys([]);
      setError(null);
    }
    onOpenChange(next);
  }

  async function handleAddSelected() {
    if (selectedKeys.length === 0) return;
    if (roles.length > 1 && !eventRole) {
      setError("Choose which role these events are for.");
      return;
    }

    const chosen = EVENT_TEMPLATES.filter((tpl) =>
      selectedKeys.includes(tpl.key)
    );
    setSaving(true);
    setError(null);

    try {
      const created: PackageItem[] = [];
      for (const [index, tpl] of chosen.entries()) {
        const payload = {
          name: tpl.name,
          price: 0,
          deposit: 0,
          deposit_type: "fixed" as const,
          sessions: tpl.sessions.map((sessionName, sessionIndex) => ({
            name: sessionName,
            order: sessionIndex,
          })),
          ...(tpl.dayMode ? { day_mode: tpl.dayMode } : {}),
          order: nextOrder + index,
          ...(eventRole ? { role: eventRole } : {}),
        };

        const response = await fetch("/api/packages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.package) {
          setError("Could not add all selected events. Please try again.");
          break;
        }
        created.push(data.package as PackageItem);
      }

      if (created.length > 0) {
        onAdded(created);
      }
      if (created.length === chosen.length) {
        handleOpenChange(false);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent
        side="bottom"
        contained
        overlayClassName="bg-black/10 supports-backdrop-filter:backdrop-blur-[2px]"
        className="flex max-h-[85dvh] flex-col overflow-hidden rounded-t-2xl border-white/60 bg-white/80 backdrop-blur-xl dark:border-white/15 dark:bg-zinc-950/75"
      >
        <SheetHeader className="shrink-0 pb-2">
          <SheetTitle>Add events from templates</SheetTitle>
          <SheetDescription>
            Choose one or more events to add. All start at RM0 — edit prices and
            details anytime.
          </SheetDescription>
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-2">
          {roles.length > 1 ? (
            <div className="px-1">
              <CatalogRoleChoice
                roles={roles}
                value={eventRole}
                onChange={setEventRole}
                legend="These events are for"
              />
            </div>
          ) : null}

          <div className="flex flex-col gap-1">
            {EVENT_TEMPLATES.map((tpl) => {
              const isSelected = selectedKeys.includes(tpl.key);
              const isMulti = tpl.sessions.length > 1;
              return (
                <button
                  key={tpl.key}
                  type="button"
                  disabled={saving}
                  onClick={() => toggleKey(tpl.key)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors disabled:pointer-events-none disabled:opacity-50",
                    isSelected
                      ? "bg-primary/12 text-foreground"
                      : "hover:bg-white/50 dark:hover:bg-white/10"
                  )}
                >
                  <span
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors",
                      isSelected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-foreground/25 bg-transparent"
                    )}
                  >
                    {isSelected ? <IconCheck className="size-3.5" /> : null}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">
                        {tpl.name}
                      </span>
                      {tpl.dayMode ? (
                        <span className="shrink-0 rounded-full bg-rose-800/10 px-2 py-0.5 text-[11px] font-medium text-rose-900 dark:bg-rose-400/15 dark:text-rose-300">
                          {tpl.dayMode === "same_day"
                            ? "Same day"
                            : "Different days"}
                        </span>
                      ) : null}
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {isMulti
                        ? `${tpl.sessions.length} sessions · ${tpl.sessions.join(", ")}`
                        : "1 session"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {error ? <p className="px-1 text-xs text-destructive">{error}</p> : null}
        </div>

        <SheetFooter className="shrink-0 flex-col gap-1.5 border-t border-white/40 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] dark:border-white/10">
          <Button
            type="button"
            size="lg"
            className="min-h-11 w-full"
            disabled={selectedKeys.length === 0 || saving}
            onClick={() => void handleAddSelected()}
          >
            {saving
              ? "Adding…"
              : selectedKeys.length === 0
                ? "Select templates to add"
                : `Add ${selectedKeys.length} event${selectedKeys.length === 1 ? "" : "s"}`}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-full"
            disabled={saving}
            onClick={() => {
              handleOpenChange(false);
              onCreateCustom();
            }}
          >
            <IconPlus className="size-4" />
            Create custom event instead
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
