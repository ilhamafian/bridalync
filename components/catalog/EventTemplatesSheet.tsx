"use client";

import { useState } from "react";
import { IconCheck, IconPlus } from "@tabler/icons-react";

import { CatalogRoleChoice } from "@/components/catalog/CatalogRoleChoice";
import type { PackageItem } from "@/components/PackagesManager";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import type {
  DepositType,
  PackageDayMode,
  PackageWalkInMode,
} from "@/schemas/packageSchema";
import type { UserRole } from "@/schemas/roleSchema";

export type EventTemplate = {
  key: string;
  name: string;
  sessions: string[];
  dayMode?: PackageDayMode;
};

export type EventTemplateDraft = {
  price: string;
  deposit: string;
  depositType: DepositType;
  walkInMode: PackageWalkInMode;
};

export const DEFAULT_TEMPLATE_DRAFT: EventTemplateDraft = {
  price: "",
  deposit: "",
  depositType: "fixed",
  walkInMode: "default",
};

const TEMPLATE_WALK_IN_OPTIONS: {
  value: PackageWalkInMode;
  label: string;
}[] = [
  { value: "default", label: "Allow both" },
  { value: "disabled", label: "No walk-in" },
  { value: "only", label: "Walk-in only" },
];

export function parseEventTemplateDraft(
  name: string,
  draft: EventTemplateDraft = DEFAULT_TEMPLATE_DRAFT
):
  | {
      price: number;
      deposit: number;
      deposit_type: DepositType;
      walk_in_mode: PackageWalkInMode;
    }
  | { error: string } {
  const priceTrimmed = draft.price.trim();
  const price = priceTrimmed === "" ? 0 : Number(priceTrimmed);
  if (!Number.isFinite(price) || price < 0) {
    return { error: `Enter a valid price for ${name}.` };
  }

  const depositTrimmed = draft.deposit.trim();
  const deposit = depositTrimmed === "" ? 0 : Number(depositTrimmed);
  if (!Number.isFinite(deposit) || deposit < 0) {
    return { error: `Enter a valid deposit for ${name}.` };
  }
  if (draft.depositType === "percent" && deposit > 100) {
    return { error: `Deposit percentage for ${name} cannot exceed 100%.` };
  }
  if (draft.depositType === "fixed" && deposit > price && price > 0) {
    return { error: `Deposit for ${name} cannot exceed the price.` };
  }

  return {
    price,
    deposit,
    deposit_type: draft.depositType,
    walk_in_mode: draft.walkInMode,
  };
}

export function buildEventTemplatePayload(
  tpl: EventTemplate,
  parsed: {
    price: number;
    deposit: number;
    deposit_type: DepositType;
    walk_in_mode: PackageWalkInMode;
  },
  order: number,
  role?: UserRole | null
) {
  return {
    name: tpl.name,
    price: parsed.price,
    deposit: parsed.deposit,
    deposit_type: parsed.deposit_type,
    walk_in_mode: parsed.walk_in_mode,
    sessions: tpl.sessions.map((sessionName, sessionIndex) => ({
      name: sessionName,
      order: sessionIndex,
    })),
    ...(tpl.dayMode ? { day_mode: tpl.dayMode } : {}),
    order,
    ...(role ? { role } : {}),
  };
}

export function EventTemplateInputs({
  idPrefix,
  draft,
  disabled,
  onChange,
}: {
  idPrefix: string;
  draft: EventTemplateDraft;
  disabled?: boolean;
  onChange: (next: EventTemplateDraft) => void;
}) {
  return (
    <div className="flex flex-col gap-2 border-t border-white/40 px-3 pt-2.5 pb-3 dark:border-white/10">
      <div className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-1">
          <label
            htmlFor={`${idPrefix}-price`}
            className="text-[11px] font-medium text-muted-foreground"
          >
            Price (RM)
          </label>
          <Input
            id={`${idPrefix}-price`}
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            placeholder="0"
            disabled={disabled}
            value={draft.price}
            onChange={(event) =>
              onChange({ ...draft, price: event.target.value })
            }
            className="h-8 bg-white/70 px-2.5 text-xs dark:bg-white/10"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label
            htmlFor={`${idPrefix}-deposit`}
            className="text-[11px] font-medium text-muted-foreground"
          >
            Deposit
          </label>
          <div className="flex items-center gap-1">
            <Input
              id={`${idPrefix}-deposit`}
              type="number"
              inputMode="decimal"
              min="0"
              max={draft.depositType === "percent" ? "100" : undefined}
              step="any"
              placeholder="0"
              disabled={disabled}
              value={draft.deposit}
              onChange={(event) =>
                onChange({ ...draft, deposit: event.target.value })
              }
              className="h-8 min-w-0 flex-1 bg-white/70 px-2.5 text-xs dark:bg-white/10"
            />
            <div
              className="flex shrink-0 overflow-hidden rounded-md border border-border bg-white/60 dark:bg-white/10"
              role="radiogroup"
              aria-label="Deposit type"
            >
              {(["fixed", "percent"] as const).map((type) => {
                const active = draft.depositType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={disabled}
                    onClick={() => onChange({ ...draft, depositType: type })}
                    className={cn(
                      "h-8 px-1.5 text-[11px] font-medium transition-colors",
                      active
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {type === "fixed" ? "RM" : "%"}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-muted-foreground">
          Walk-in
        </span>
        <div
          className="grid grid-cols-3 gap-1"
          role="radiogroup"
          aria-label="Walk-in setting"
        >
          {TEMPLATE_WALK_IN_OPTIONS.map((option) => {
            const active = draft.walkInMode === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={disabled}
                onClick={() =>
                  onChange({ ...draft, walkInMode: option.value })
                }
                className={cn(
                  "h-7 rounded-md border px-1.5 text-[11px] font-medium transition-colors",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-white/60 text-muted-foreground hover:text-foreground dark:bg-white/10"
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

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
  const [drafts, setDrafts] = useState<Record<string, EventTemplateDraft>>({});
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
    setError(null);
  }

  function updateDraft(key: string, next: EventTemplateDraft) {
    setDrafts((current) => ({ ...current, [key]: next }));
    setError(null);
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      setSelectedKeys([]);
      setDrafts({});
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
    const parsedItems: {
      tpl: EventTemplate;
      parsed: {
        price: number;
        deposit: number;
        deposit_type: DepositType;
        walk_in_mode: PackageWalkInMode;
      };
    }[] = [];
    for (const tpl of chosen) {
      const parsed = parseEventTemplateDraft(tpl.name, drafts[tpl.key]);
      if ("error" in parsed) {
        setError(parsed.error);
        return;
      }
      parsedItems.push({ tpl, parsed });
    }

    setSaving(true);
    setError(null);

    try {
      const created: PackageItem[] = [];
      for (const [index, item] of parsedItems.entries()) {
        const payload = buildEventTemplatePayload(
          item.tpl,
          item.parsed,
          nextOrder + index,
          eventRole
        );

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
            Choose one or more events to add. Set a price, deposit, and walk-in
            option for each, or leave blank to edit later.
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
                <div
                  key={tpl.key}
                  className={cn(
                    "overflow-hidden rounded-xl transition-colors",
                    isSelected
                      ? "bg-primary/12 text-foreground"
                      : "hover:bg-white/50 dark:hover:bg-white/10"
                  )}
                >
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => toggleKey(tpl.key)}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left disabled:pointer-events-none disabled:opacity-50"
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
                  {isSelected ? (
                    <EventTemplateInputs
                      idPrefix={`sheet-tpl-${tpl.key}`}
                      draft={drafts[tpl.key] ?? DEFAULT_TEMPLATE_DRAFT}
                      disabled={saving}
                      onChange={(next) => updateDraft(tpl.key, next)}
                    />
                  ) : null}
                </div>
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
            {saving ? <Spinner /> : null}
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
