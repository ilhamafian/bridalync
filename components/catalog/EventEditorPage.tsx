"use client";
import { SettingsCard } from "@/components/dashboard/GlassCard";

import { useState } from "react";
import { IconPlus, IconTrash } from "@tabler/icons-react";

import { CatalogRoleChoice } from "@/components/catalog/CatalogRoleChoice";
import { DepositField, parseDepositInput } from "@/components/catalog/DepositField";
import { BackButton } from "@/components/dashboard/BackButton";
import { EmptyCard } from "@/components/dashboard/DashboardHome";
import { SettingsFeedback, SettingsSection } from "@/components/dashboard/settings/SettingsUi";
import type { PackageItem } from "@/components/PackagesManager";
import { ProcessingFeeHint } from "@/components/catalog/ProcessingFeeHint";
import { RegionPriceList } from "@/components/RegionPriceList";
import { SortableList } from "@/components/SortableList";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type {
  DepositType,
  PackageDayMode,
  PackageWalkInMode,
} from "@/schemas/packageSchema";
import type { UserRole } from "@/schemas/roleSchema";
import type { SchedulingMode } from "@/schemas/userSchema";
import { getEventDayMode, getEventSessions } from "@/utils/booking/events";
import type { RegionId } from "@/schemas/settingSchema";
import {
  omitRegions,
  parseRegionPriceInputs,
  toRegionPriceInputs,
  type RegionPriceInputs,
} from "@/utils/booking/regions";
import { EVENTS_SETTINGS_HREF } from "@/utils/dashboardShell";
import type { StyleTerms } from "@/utils/styleTerms";

const inputClassName = cn(
  "h-10 w-full rounded-md border border-border bg-white/60 px-3 text-sm text-foreground dark:bg-white/5",
  "placeholder:text-muted-foreground",
  "outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
);

const DAY_MODE_OPTIONS: { value: PackageDayMode; label: string }[] = [
  { value: "same_day", label: "Same day" },
  { value: "different_day", label: "Different days" },
];

const WALK_IN_OPTIONS: {
  value: PackageWalkInMode;
  label: string;
  description: string;
}[] = [
  {
    value: "default",
    label: "Allow both",
    description: "Clients can enter a venue or choose walk-in.",
  },
  {
    value: "disabled",
    label: "Disable walk-in",
    description: "Clients must enter a venue address.",
  },
  {
    value: "only",
    label: "Walk-in only",
    description: "Clients come to your saved location.",
  },
];

type SessionRow = { id: string; name: string; duration: string };

type EventFormState = {
  name: string;
  description: string;
  price: string;
  deposit: string;
  depositType: DepositType;
  regionPrices: RegionPriceInputs;
  duration: string;
  sessions: SessionRow[];
  dayMode: PackageDayMode;
  walkInMode: PackageWalkInMode;
};

function createRowId() {
  return crypto.randomUUID();
}

function minutesToHoursInput(minutes: number) {
  return Number((minutes / 60).toFixed(2)).toString();
}

function parseHoursToMinutes(value: string) {
  const hours = Number(value);
  if (!Number.isFinite(hours)) return null;
  const minutes = Math.round(hours * 60);
  if (minutes < 15 || minutes > 12 * 60) return null;
  return minutes;
}

function toForm(pkg: PackageItem | null): EventFormState {
  if (!pkg) {
    return {
      name: "",
      description: "",
      price: "",
      deposit: "",
      depositType: "fixed",
      regionPrices: {},
      duration: "2",
      sessions: [{ id: createRowId(), name: "", duration: "" }],
      dayMode: "same_day",
      walkInMode: "default",
    };
  }
  return {
    name: pkg.name,
    description: pkg.description ?? "",
    price: pkg.price?.toString() ?? "",
    deposit: pkg.deposit?.toString() ?? "",
    depositType: pkg.deposit_type ?? "fixed",
    regionPrices: toRegionPriceInputs(pkg.region_prices),
    duration:
      pkg.duration_minutes != null
        ? minutesToHoursInput(pkg.duration_minutes)
        : "2",
    sessions: getEventSessions(pkg).map((session) => ({
      id: createRowId(),
      name: session.name,
      duration:
        session.duration_minutes != null
          ? minutesToHoursInput(session.duration_minutes)
          : "",
    })),
    dayMode: getEventDayMode(pkg),
    walkInMode: pkg.walk_in_mode ?? "default",
  };
}

function parseOptionalNumber(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Add (`pkg` null) or edit an event on its own page; remount with a new `key` to reset. */
export function EventEditorPage({
  pkg,
  draft = null,
  notFound,
  nextOrder,
  chargeBy,
  regionPricesPerEvent,
  hybridTravel = false,
  baseRegion = null,
  unservedRegions,
  styleTerms,
  roles = [],
  scheduling = "slot",
  onSaved,
}: {
  pkg: PackageItem | null;
  /** Seeds a new event (duplicate). Ignored while editing. */
  draft?: PackageItem | null;
  /** Editing an id that doesn't exist. */
  notFound: boolean;
  nextOrder: number;
  chargeBy: "package" | "style";
  regionPricesPerEvent: boolean;
  /** Home price plus a full price for each state outside the base state. */
  hybridTravel?: boolean;
  baseRegion?: RegionId | null;
  /** Hidden from "Price by state"; their stored prices are kept. */
  unservedRegions: RegionId[];
  styleTerms: StyleTerms;
  /** Account roles. Two roles require a choice on this event. */
  roles?: readonly UserRole[];
  /** Duration is only used when clients book by ready-by time. */
  scheduling?: SchedulingMode;
  onSaved: (saved: PackageItem) => void;
}) {
  const seed = pkg ?? draft;
  const [form, setForm] = useState(() => toForm(seed));
  const [eventRole, setEventRole] = useState<UserRole | null>(
    seed?.role ?? (roles.length === 1 ? roles[0]! : null)
  );
  const effectiveRole = eventRole ?? (roles.length === 1 ? roles[0] : undefined);
  const showDuration =
    scheduling === "dynamic" && effectiveRole === "brideassistant";
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (notFound) {
    return (
      <div className="flex flex-col gap-4 px-4 md:px-8">
        <BackButton fallbackHref={EVENTS_SETTINGS_HREF} />
        <EmptyCard>Event not found.</EmptyCard>
      </div>
    );
  }

  async function handleSave() {
    const name = form.name.trim();
    if (!name) {
      setError("Event name is required.");
      return;
    }

    const sessionNames = form.sessions.map((session) => session.name.trim());
    if (sessionNames.length === 1 && !sessionNames[0]) {
      sessionNames[0] = name;
    }
    if (sessionNames.some((sessionName) => !sessionName)) {
      setError("Name every session.");
      return;
    }

    const regionPrices = parseRegionPriceInputs(form.regionPrices);
    if (!regionPrices) {
      setError("Enter a valid price for each state, or leave it blank.");
      return;
    }
    if (
      regionPricesPerEvent &&
      Object.keys(omitRegions(regionPrices, unservedRegions)).length === 0
    ) {
      setError("Enter a price for at least one state.");
      return;
    }

    if (roles.length > 1 && !eventRole) {
      setError("Choose which role this event is for.");
      return;
    }

    const duration = parseHoursToMinutes(form.duration);
    const durationValid = duration !== null;
    if (showDuration && !durationValid) {
      setError("Enter a duration between 0.25 and 12 hours.");
      return;
    }
    const sessionDurations = form.sessions.map((session) => {
      const trimmed = session.duration.trim();
      if (!trimmed) return undefined;
      return parseHoursToMinutes(trimmed);
    });
    if (
      showDuration &&
      sessionDurations.some((minutes) => minutes === null)
    ) {
      setError("Each session duration must be between 0.25 and 12 hours.");
      return;
    }

    const deposit = parseDepositInput(form.deposit, form.depositType);
    if (deposit === null) {
      setError(
        form.depositType === "percent"
          ? "Enter a deposit between 0% and 100%."
          : "Enter a valid deposit."
      );
      return;
    }

    const payload = {
      name,
      description: form.description.trim(),
      price: parseOptionalNumber(form.price),
      region_prices: regionPrices,
      deposit,
      deposit_type: form.depositType,
      ...((showDuration || pkg?.duration_minutes != null) &&
      durationValid
        ? { duration_minutes: duration }
        : {}),
      sessions: sessionNames.map((sessionName, index) => ({
        name: sessionName,
        order: index,
        ...(typeof sessionDurations[index] === "number"
          ? { duration_minutes: sessionDurations[index] }
          : {}),
      })),
      day_mode: form.dayMode,
      walk_in_mode: form.walkInMode,
      order: pkg?.order ?? nextOrder,
      ...(eventRole ? { role: eventRole } : {}),
    };

    setSaving(true);
    setError(null);
    try {
      const response = await fetch(
        pkg ? `/api/packages/${pkg._id}` : "/api/packages",
        {
          method: pkg ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError("Could not save event.");
        return;
      }
      onSaved(data.package as PackageItem);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 px-4 md:px-8">
      <BackButton fallbackHref={EVENTS_SETTINGS_HREF} />
      <section>
        <h2 className="text-xl font-semibold tracking-tight">
          {pkg ? "Edit event" : "New event"}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          What clients book from your profile.
        </p>
      </section>

      <SettingsSection title="Details">
        <SettingsCard >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="event-name">Name</Label>
            <Input
              id="event-name"
              className={inputClassName}
              value={form.name}
              onChange={(event) =>
                setForm((current) => ({ ...current, name: event.target.value }))
              }
              placeholder="Nikah & Sanding"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="event-description">Description (optional)</Label>
            <Textarea
              id="event-description"
              className="min-h-24 bg-white/60 text-sm dark:bg-white/5"
              value={form.description}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  description: event.target.value,
                }))
              }
              placeholder={"What's included\n\nTiming notes"}
            />
            <p className="text-xs text-muted-foreground">
              Press Enter for a new line. Clients see paragraphs as you write them.
            </p>
          </div>
        </SettingsCard>
      </SettingsSection>

      <SettingsSection
        title="Sessions"
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setForm((current) => ({
                ...current,
                sessions: [
                  ...current.sessions,
                  { id: createRowId(), name: "", duration: "" },
                ],
              }))
            }
          >
            <IconPlus />
            Add session
          </Button>
        }
      >
        <SettingsCard >
          {showDuration ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="event-duration">Duration (hours)</Label>
            <Input
              id="event-duration"
              className={inputClassName}
              type="number"
              inputMode="decimal"
              min="0.25"
              max="12"
              step="0.5"
              value={form.duration}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  duration: event.target.value,
                }))
              }
            />
            <p className="text-xs text-muted-foreground">
              How long each session takes. A session below can use its own
              duration. Travel time is separate.
            </p>
          </div>
          ) : null}
          <SortableList
            items={form.sessions}
            getItemId={(session) => session.id}
            onReorder={(sessions) =>
              setForm((current) => ({ ...current, sessions }))
            }
            className="gap-2"
            renderItem={(session, index) => (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Input
                  className={inputClassName}
                  value={session.name}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      sessions: current.sessions.map((item) =>
                        item.id === session.id
                          ? { ...item, name: event.target.value }
                          : item
                      ),
                    }))
                  }
                  placeholder={
                    form.sessions.length === 1
                      ? form.name.trim() || "Session name"
                      : index === 0
                        ? "Nikah"
                        : index === 1
                          ? "Sanding"
                          : `Session ${index + 1}`
                  }
                  aria-label={`Session ${index + 1} name`}
                />
                {showDuration && form.sessions.length > 1 ? (
                  <Input
                    className={cn(inputClassName, "sm:w-36")}
                    type="number"
                    inputMode="decimal"
                    min="0.25"
                    max="12"
                    step="0.5"
                    value={session.duration}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        sessions: current.sessions.map((item) =>
                          item.id === session.id
                            ? { ...item, duration: event.target.value }
                            : item
                        ),
                      }))
                    }
                    placeholder={form.duration || "Hours"}
                    aria-label={`Session ${index + 1} duration in hours`}
                  />
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={form.sessions.length === 1}
                  onClick={() =>
                    setForm((current) => ({
                      ...current,
                      sessions: current.sessions.filter(
                        (item) => item.id !== session.id
                      ),
                    }))
                  }
                  aria-label={`Remove session ${index + 1}`}
                >
                  <IconTrash />
                </Button>
              </div>
            )}
          />

          {form.sessions.length > 1 ? (
            <div className="flex flex-col gap-1.5">
              <Label>Sessions are on</Label>
              <div
                className="grid grid-cols-2 gap-2"
                role="radiogroup"
                aria-label="Sessions are on"
              >
                {DAY_MODE_OPTIONS.map((option) => {
                  const selected = form.dayMode === option.value;
                  return (
                    <Button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      variant={selected ? "default" : "outline"}
                      onClick={() =>
                        setForm((current) => ({
                          ...current,
                          dayMode: option.value,
                        }))
                      }
                    >
                      {option.label}
                    </Button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                {form.dayMode === "same_day"
                  ? "Clients book every session on the same date."
                  : "Clients book each session on a different date."}
              </p>
            </div>
          ) : null}
        </SettingsCard>
      </SettingsSection>

      {roles.length > 1 ? (
        <SettingsSection title="Service">
          <SettingsCard>
            <CatalogRoleChoice
              roles={roles}
              value={eventRole}
              onChange={setEventRole}
              legend="This event is for"
            />
          </SettingsCard>
        </SettingsSection>
      ) : null}

      {chargeBy === "style" ? (
        <SettingsSection title="Pricing">
          <SettingsCard >
            <p className="text-muted-foreground">
              You charge by {styleTerms.one}, so prices are set on your{" "}
              {styleTerms.many}.
            </p>
          </SettingsCard>
        </SettingsSection>
      ) : (
        <>
          {regionPricesPerEvent ? (
            <SettingsSection title="Price by state">
              <RegionPriceList
                value={form.regionPrices}
                onChange={(regionPrices) =>
                  setForm((current) => ({ ...current, regionPrices }))
                }
                feeHint="full"
                hiddenRegions={unservedRegions}
              />
              <p className="text-xs text-muted-foreground">
                The full event price for a venue in that state, travel
                included. Leave a state blank if you don&apos;t serve it.
              </p>
            </SettingsSection>
          ) : (
            <>
              <SettingsSection
                title={hybridTravel ? "Price in your base state" : "Price"}
              >
                <SettingsCard >
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="event-price">Price (RM, optional)</Label>
                    <Input
                      id="event-price"
                      className={inputClassName}
                      type="number"
                      min="0"
                      step="1"
                      value={form.price}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          price: event.target.value,
                        }))
                      }
                      placeholder="1500"
                    />
                    <ProcessingFeeHint amountRm={form.price} />
                    {hybridTravel ? (
                      <p className="text-xs text-muted-foreground">
                        Charged once for venues in your base state, plus the
                        per-km rate.
                      </p>
                    ) : null}
                  </div>
                </SettingsCard>
              </SettingsSection>
              {hybridTravel ? (
                <SettingsSection title="Price by state">
                  <RegionPriceList
                    value={form.regionPrices}
                    onChange={(regionPrices) =>
                      setForm((current) => ({ ...current, regionPrices }))
                    }
                    feeHint="extra"
                    hiddenRegions={
                      baseRegion
                        ? [...unservedRegions, baseRegion]
                        : unservedRegions
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    The full event price for a venue in that state, travel
                    included. Your base state uses the price above. Leave a
                    state blank if you don&apos;t take this event there.
                  </p>
                </SettingsSection>
              ) : null}
            </>
          )}

          <SettingsSection title="Deposit">
            <SettingsCard >
              <DepositField
                label="Deposit (optional)"
                value={form.deposit}
                type={form.depositType}
                inputClassName={inputClassName}
                onValueChange={(deposit) =>
                  setForm((current) => ({ ...current, deposit }))
                }
                onTypeChange={(depositType) =>
                  setForm((current) => ({ ...current, depositType }))
                }
              />
            </SettingsCard>
          </SettingsSection>
        </>
      )}

      <SettingsSection title="Walk-in">
        <SettingsCard>
          <div
            className="grid grid-cols-3 gap-2"
            role="radiogroup"
            aria-label="Walk-in setting"
          >
            {WALK_IN_OPTIONS.map((option) => {
              const selected = form.walkInMode === option.value;
              return (
                <Button
                  key={option.value}
                  type="button"
                  size="sm"
                  variant={selected ? "default" : "outline"}
                  role="radio"
                  aria-checked={selected}
                  className="h-auto min-h-9 px-2 py-2 text-xs whitespace-normal"
                  onClick={() =>
                    setForm((current) => ({
                      ...current,
                      walkInMode: option.value,
                    }))
                  }
                >
                  {option.label}
                </Button>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            {WALK_IN_OPTIONS.find((o) => o.value === form.walkInMode)?.description}
          </p>
        </SettingsCard>
      </SettingsSection>

      <SettingsFeedback error={error} />
      <Button
        type="button"
        size="lg"
        className="min-h-11"
        onClick={handleSave}
        disabled={saving}
      >
        {saving ? <Spinner /> : null}
        {saving ? "Saving…" : "Save"}
      </Button>
    </div>
  );
}
