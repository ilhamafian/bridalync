"use client";
import { SettingsCard, SettingsList, GlassRadioGroup } from "@/components/dashboard/GlassCard";

import { useMemo, useRef, useState } from "react";
import {
  IconBed,
  IconCar,
  IconEye,
  IconEyeOff,
  IconMap,
  IconMapPin,
  IconPlus,
  IconRoute,
  IconTrash,
  IconUserHeart,
} from "@tabler/icons-react";

import { IconBadge, RowText, SettingsSection, settingsRowClassName } from "@/components/dashboard/settings/SettingsUi";
import { LocationMapPicker, MapsProvider } from "@/components/LocationMapPicker";
import { Button } from "@/components/ui/button";
import { RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useVenueRegions, venueKey } from "@/hooks/use-venue-regions";
import { cn } from "@/lib/utils";
import type { Address } from "@/schemas/addressSchema";
import {
  MAX_DISTANCE_RATES,
  type AccommodationProvider,
  type RegionId,
  type TravelMode,
  type TravelSetting,
} from "@/schemas/settingSchema";
import { getRegionLabel, MALAYSIA_REGIONS } from "@/utils/booking/regions";
import {
  getDistanceRates,
  LONG_DISTANCE_THRESHOLD_KM,
} from "@/utils/booking/travel";

const MAX_LONG_DISTANCE_THRESHOLD_KM = 100_000;
import type { StyleTerms } from "@/utils/styleTerms";

type StatesTab = "areas" | "travel-days";
type ChargeBy = "package" | "style";

export const DISABLED_TRAVEL_LOCATION: Address = {
  placeId: "travel-disabled",
  formattedAddress: "Travel not enabled",
  displayName: "Travel not enabled",
  location: { lat: 0, lng: 0 },
};

/** Travel settings as saved by the form; `long_distance_rate_per_km: null` clears it. */
export type TravelSettingsPayload = Omit<
  TravelSetting,
  "long_distance_rate_per_km"
> & { long_distance_rate_per_km?: number | null };

function savedLocation(travel: TravelSetting): Address | null {
  return travel.location.placeId !== DISABLED_TRAVEL_LOCATION.placeId
    ? travel.location
    : null;
}

export type BaseRegionStatus = "none" | "loading" | "ready" | "error";

type DistanceRateDraft = {
  key: string;
  overKm: string;
  rate: string;
};

/** `0` stays visible. An empty field is not a saved rate. */
function rateFieldValue(rate: number | null | undefined) {
  return rate == null || Number.isNaN(rate) ? "" : String(rate);
}

function distanceRateDrafts(travel: TravelSetting): DistanceRateDraft[] {
  const rates = getDistanceRates(travel);
  if (rates.length > 0) {
    return rates.map((tier, index) => ({
      key: `distance-rate-${index}-${tier.overKm}`,
      overKm: String(tier.overKm),
      rate: rateFieldValue(tier.ratePerKm),
    }));
  }
  return [
    {
      key: "distance-rate-0",
      overKm: String(
        travel.long_distance_threshold_km ?? LONG_DISTANCE_THRESHOLD_KM
      ),
      rate: "",
    },
  ];
}

export function useTravelSettingsForm(initial: TravelSetting) {
  const [saved, setSaved] = useState(initial);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [ratePerKm, setRatePerKm] = useState(rateFieldValue(initial.rate_per_km));
  const [distanceTiers, setDistanceTiers] = useState(() =>
    distanceRateDrafts(initial)
  );
  const nextTierId = useRef(0);
  const [location, setLocation] = useState<Address | null>(
    savedLocation(initial)
  );
  const [mode, setMode] = useState<TravelMode>(initial.mode ?? "distance");
  const [accommodationBy, setAccommodationBy] = useState<AccommodationProvider>(
    initial.accommodation_by ?? "self"
  );
  const [bufferRegions, setBufferRegions] = useState<RegionId[]>(
    initial.travel_buffer_regions ?? []
  );
  const [unservedRegions, setUnservedRegions] = useState<RegionId[]>(
    initial.unserved_regions ?? []
  );
  const [showFee, setShowFee] = useState(initial.show_fee === true);
  const [statesTab, setStatesTab] = useState<StatesTab>("areas");

  const baseLocations = useMemo(() => [location], [location]);
  const venueRegions = useVenueRegions(baseLocations, !!location);
  const detectedRegion = location
    ? venueRegions[venueKey(location.location)]
    : undefined;
  const baseRegionStatus: BaseRegionStatus = !location
    ? "none"
    : (detectedRegion?.status ?? "loading");
  const baseRegion: RegionId | null =
    detectedRegion?.status === "ready"
      ? detectedRegion.regionId
      : baseRegionStatus === "loading" || baseRegionStatus === "none"
        ? (saved.base_region ?? null)
        : null;

  const hiddenPriceRegions = unservedRegions.filter((id) => id !== baseRegion);

  function reset(next: TravelSetting) {
    setSaved(next);
    setEnabled(next.enabled);
    setRatePerKm(rateFieldValue(next.rate_per_km));
    setDistanceTiers(distanceRateDrafts(next));
    setLocation(savedLocation(next));
    setMode(next.mode ?? "distance");
    setAccommodationBy(next.accommodation_by ?? "self");
    setBufferRegions(next.travel_buffer_regions ?? []);
    setUnservedRegions(next.unserved_regions ?? []);
    setShowFee(next.show_fee === true);
  }

  /**
   * Validates the form. By state and Hybrid price each event per state and the
   * caller switches `charge_by` to event.
   */
  function buildTravel(): { travel: TravelSettingsPayload } | { error: string } {
    if (baseRegionStatus === "loading") {
      return { error: "Still detecting your base state. Try again in a moment." };
    }
    if (accommodationBy === "client" && !baseRegion) {
      return {
        error:
          "Pick a base location in Malaysia so your base state can be detected.",
      };
    }
    const accommodation = {
      accommodation_by: accommodationBy,
      ...(baseRegion ? { base_region: baseRegion } : {}),
      travel_buffer_regions: bufferRegions.filter(
        (id) => id !== baseRegion && !unservedRegions.includes(id)
      ),
      unserved_regions: hiddenPriceRegions,
    };

    if (enabled && mode === "region") {
      return {
        travel: {
          enabled: true,
          mode: "region",
          rate_per_km: saved.rate_per_km,
          region_mode: "per_event",
          region_prices: saved.region_prices,
          location: location ?? saved.location,
          show_fee: showFee,
          ...accommodation,
        },
      };
    }

    if (enabled && mode === "hybrid") {
      const rates = parseDistanceRates(ratePerKm, distanceTiers);
      if ("error" in rates) return rates;
      if (!location) {
        return { error: "Pick a base location on the map." };
      }
      if (!baseRegion) {
        return {
          error:
            "Pick a base location in Malaysia so your base state can be detected.",
        };
      }

      return {
        travel: {
          enabled: true,
          mode: "hybrid",
          rate_per_km: rates.ratePerKm,
          distance_rates: rates.distanceRates,
          long_distance_rate_per_km: rates.longDistanceRatePerKm,
          long_distance_threshold_km: rates.longDistanceThresholdKm,
          region_mode: "per_event",
          region_prices: saved.region_prices,
          location,
          show_fee: showFee,
          ...accommodation,
        },
      };
    }

    if (enabled) {
      const rates = parseDistanceRates(ratePerKm, distanceTiers);
      if ("error" in rates) return rates;
      if (!location) {
        return { error: "Pick a base location on the map." };
      }

      return {
        travel: {
          enabled: true,
          mode: "distance",
          rate_per_km: rates.ratePerKm,
          distance_rates: rates.distanceRates,
          long_distance_rate_per_km: rates.longDistanceRatePerKm,
          long_distance_threshold_km: rates.longDistanceThresholdKm,
          location,
          show_fee: showFee,
          ...accommodation,
        },
      };
    }

    return {
      travel: {
        enabled: false,
        rate_per_km: 0,
        location: location ?? DISABLED_TRAVEL_LOCATION,
        show_fee: showFee,
        ...accommodation,
      },
    };
  }

  function updateDistanceTier(
    key: string,
    patch: Partial<Pick<DistanceRateDraft, "overKm" | "rate">>
  ) {
    setDistanceTiers((current) =>
      current.map((tier) => (tier.key === key ? { ...tier, ...patch } : tier))
    );
  }

  function addDistanceTier() {
    setDistanceTiers((current) => {
      if (current.length >= MAX_DISTANCE_RATES) return current;
      const highest = current.reduce((max, tier) => {
        const km = Number(tier.overKm);
        return Number.isInteger(km) && km > max ? km : max;
      }, 0);
      nextTierId.current += 1;
      return [
        ...current,
        {
          key: `distance-rate-new-${nextTierId.current}`,
          overKm: String(
            highest > 0 ? highest + 50 : LONG_DISTANCE_THRESHOLD_KM
          ),
          rate: "",
        },
      ];
    });
  }

  function removeDistanceTier(key: string) {
    setDistanceTiers((current) =>
      current.length <= 1 ? current : current.filter((tier) => tier.key !== key)
    );
  }

  return {
    enabled,
    setEnabled,
    ratePerKm,
    setRatePerKm,
    distanceTiers,
    updateDistanceTier,
    addDistanceTier,
    removeDistanceTier,
    location,
    setLocation,
    mode,
    setMode,
    accommodationBy,
    setAccommodationBy,
    baseRegion,
    baseRegionStatus,
    bufferRegions,
    setBufferRegions,
    unservedRegions,
    setUnservedRegions,
    showFee,
    setShowFee,
    statesTab,
    setStatesTab,
    hiddenPriceRegions,
    reset,
    buildTravel,
  };
}

export type TravelSettingsForm = ReturnType<typeof useTravelSettingsForm>;

function parseDistanceRates(
  ratePerKm: string,
  tiers: DistanceRateDraft[]
):
  | {
      ratePerKm: number;
      distanceRates: { over_km: number; rate_per_km: number }[];
      /** Set only when there is exactly one extra rate, for older readers. */
      longDistanceRatePerKm: number | null;
      longDistanceThresholdKm: number;
    }
  | { error: string } {
  const rateRaw = ratePerKm.trim();
  const parsedRate = Number.parseFloat(rateRaw);
  if (rateRaw === "" || Number.isNaN(parsedRate) || parsedRate < 0) {
    return { error: "Enter a valid travel rate per km." };
  }

  const distanceRates: { over_km: number; rate_per_km: number }[] = [];
  const seenKm = new Set<number>();
  let blankThreshold = LONG_DISTANCE_THRESHOLD_KM;
  for (const tier of tiers) {
    const tierRateRaw = tier.rate.trim();
    const overKm = Number(tier.overKm.trim());
    const kmValid =
      Number.isInteger(overKm) &&
      overKm >= 1 &&
      overKm <= MAX_LONG_DISTANCE_THRESHOLD_KM;
    if (tierRateRaw === "") {
      if (tiers.length > 1) {
        return { error: "Enter a rate for each distance, or remove it." };
      }
      if (!kmValid) {
        return {
          error: "Enter a whole number of km for when each rate starts.",
        };
      }
      blankThreshold = overKm;
      continue;
    }
    const tierRate = Number.parseFloat(tierRateRaw);
    if (Number.isNaN(tierRate) || tierRate < 0) {
      return { error: "Enter a valid rate for each distance." };
    }
    if (!kmValid) {
      return {
        error: "Enter a whole number of km for when each rate starts.",
      };
    }
    if (seenKm.has(overKm)) {
      return { error: "Each distance can only have one rate." };
    }
    seenKm.add(overKm);
    distanceRates.push({ over_km: overKm, rate_per_km: tierRate });
  }

  distanceRates.sort((left, right) => left.over_km - right.over_km);
  const only = distanceRates.length === 1 ? distanceRates[0] : null;
  return {
    ratePerKm: parsedRate,
    distanceRates,
    longDistanceRatePerKm: only ? only.rate_per_km : null,
    longDistanceThresholdKm: only ? only.over_km : blankThreshold,
  };
}

function formatExampleNumber(amount: number) {
  const rounded = Math.round(amount * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

/** Example sentence. Distances at or under a threshold keep the cheaper rate. */
function longDistanceExample(
  standardRaw: string,
  tiers: DistanceRateDraft[]
) {
  const standardParsed = Number.parseFloat(standardRaw);
  const standard =
    Number.isFinite(standardParsed) && standardParsed >= 0 ? standardParsed : 1;
  const filled = tiers
    .map((tier) => ({
      overKm: Number(tier.overKm),
      rate: Number.parseFloat(tier.rate),
    }))
    .filter(
      (tier) =>
        Number.isInteger(tier.overKm) &&
        tier.overKm > 0 &&
        Number.isFinite(tier.rate) &&
        tier.rate >= 0
    )
    .sort((left, right) => left.overKm - right.overKm);
  const threshold = filled[0]?.overKm ?? LONG_DISTANCE_THRESHOLD_KM;
  const nearKm = Math.min(10, threshold);
  const far = filled[filled.length - 1];
  const farKm = (far?.overKm ?? threshold) + 20;
  const farRate = far?.rate ?? 1.5;
  return `For example, ${nearKm} km away at RM ${formatExampleNumber(standard)}/km adds RM ${formatExampleNumber(nearKm * 2 * standard)}, and ${farKm} km at RM ${formatExampleNumber(farRate)}/km adds RM ${formatExampleNumber(farKm * 2 * farRate)}.`;
}

function RateRow({
  id,
  label,
  description,
  value,
  onChange,
  placeholder,
}: {
  id: string;
  label: string;
  description: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div
      className={cn(
        settingsRowClassName,
        "hover:bg-transparent dark:hover:bg-transparent"
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <span className="text-xs text-muted-foreground">{description}</span>
      </div>
      <div className="flex h-9 w-32 shrink-0 items-center rounded-md border border-border bg-white/60 px-2 text-sm focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30 dark:bg-white/5">
        <span className="pr-1 text-muted-foreground">RM</span>
        <input
          id={id}
          type="number"
          min="0"
          step="0.01"
          inputMode="decimal"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className="h-full w-full min-w-0 bg-transparent text-right outline-none placeholder:text-muted-foreground"
        />
      </div>
    </div>
  );
}

function LongDistanceRateRow({
  tierKey,
  thresholdKm,
  onThresholdChange,
  rate,
  onRateChange,
  onRemove,
}: {
  tierKey: string;
  thresholdKm: string;
  onThresholdChange: (value: string) => void;
  rate: string;
  onRateChange: (value: string) => void;
  onRemove?: () => void;
}) {
  const kmId = `travel-distance-km-${tierKey}`;
  const rateId = `travel-distance-rate-${tierKey}`;
  return (
    <div
      className={cn(
        settingsRowClassName,
        "hover:bg-transparent dark:hover:bg-transparent"
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
          <label htmlFor={kmId}>Over</label>
          <input
            id={kmId}
            type="number"
            min={1}
            max={MAX_LONG_DISTANCE_THRESHOLD_KM}
            step="1"
            inputMode="numeric"
            value={thresholdKm}
            onChange={(event) => onThresholdChange(event.target.value)}
            aria-label="Kilometres before this rate"
            className="h-7 w-20 rounded-md border border-border bg-white/60 px-1 text-center text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30 dark:bg-white/5"
          />
          <span>km</span>
        </div>
        <span className="text-xs text-muted-foreground">
          Optional. Replaces the standard rate for the whole trip past this
          distance.
        </span>
      </div>
        <div className="flex shrink-0 items-center gap-1">
        <div className="flex h-9 w-32 items-center rounded-md border border-border bg-white/60 px-2 text-sm focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30 dark:bg-white/5">
          <span className="pr-1 text-muted-foreground">RM</span>
          <input
            id={rateId}
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            value={rate}
            onChange={(event) => onRateChange(event.target.value)}
            placeholder="—"
            aria-label="Rate per km past that distance"
            className="h-full w-full min-w-0 bg-transparent text-right outline-none placeholder:text-muted-foreground"
          />
        </div>
        {onRemove ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove the rate over ${thresholdKm || "this"} km`}
            onClick={onRemove}
          >
            <IconTrash />
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function baseRegionText(status: BaseRegionStatus, baseRegion: RegionId | null) {
  switch (status) {
    case "none":
      return "Your base state is detected from this location.";
    case "loading":
      return "Detecting your base state…";
    case "error":
      return "Couldn't detect your base state. Pick the location again.";
    case "ready":
      return baseRegion
        ? `Base state: ${getRegionLabel(baseRegion)}`
        : "This location isn't in a Malaysian state.";
  }
}

export function TravelSettingsFields({
  form,
  chargeBy,
  styleTerms,
}: {
  form: TravelSettingsForm;
  chargeBy: ChargeBy;
  styleTerms: StyleTerms;
}) {
  const { enabled, mode, baseRegion, unservedRegions, bufferRegions } = form;
  const travelDayRegions = MALAYSIA_REGIONS.filter(
    (region) =>
      region.id !== baseRegion && !unservedRegions.includes(region.id)
  );

  return (
    <>
      <SettingsSection title="Travel fee">
        <SettingsList >
          <label className={cn(settingsRowClassName, "cursor-pointer")}>
            <IconBadge icon={IconCar} />
            <RowText
              title="Enable travel fee"
              description="Charge clients for travelling to their venue."
            />
            <Switch checked={enabled} onCheckedChange={form.setEnabled} />
          </label>
        </SettingsList>
      </SettingsSection>

      {enabled ? (
        <SettingsSection title="Charge by">
          <GlassRadioGroup
            value={mode}
            onValueChange={(value) => form.setMode(value as TravelMode)}
          >
            <label className={cn(settingsRowClassName, "cursor-pointer")}>
              <IconBadge icon={IconRoute} />
              <RowText
                title="By distance"
                description="A rate per km from your base location."
              />
              <RadioGroupItem value="distance" aria-label="By distance" />
            </label>
            <label className={cn(settingsRowClassName, "cursor-pointer")}>
              <IconBadge icon={IconMap} />
              <RowText
                title="By state"
                description="Each event has its own price for the states you serve."
              />
              <RadioGroupItem value="region" aria-label="By state" />
            </label>
            <label className={cn(settingsRowClassName, "cursor-pointer")}>
              <IconBadge icon={IconMapPin} />
              <RowText
                title="Hybrid"
                description="Distance inside your base state. Each event's price for other states."
              />
              <RadioGroupItem value="hybrid" aria-label="Hybrid" />
            </label>
          </GlassRadioGroup>
        </SettingsSection>
      ) : null}

      <MapsProvider>
        <SettingsSection title="Base location">
          <SettingsCard >
            <LocationMapPicker
              value={form.location}
              onChange={form.setLocation}
            />
            <p className="text-xs text-muted-foreground">
              {baseRegionText(form.baseRegionStatus, baseRegion)}
            </p>
          </SettingsCard>
        </SettingsSection>
      </MapsProvider>

      {enabled && mode === "region" ? (
        <SettingsCard>
          <p className="text-muted-foreground">
            Set each event&apos;s price per state in Events &amp;{" "}
            {styleTerms.many}. The price already includes travel, so clients
            see one price for the event.
            {chargeBy === "style"
              ? " This switches you to charging by event."
              : ""}
          </p>
        </SettingsCard>
      ) : null}

      {enabled && mode === "hybrid" ? (
        <SettingsCard>
          <p className="text-muted-foreground">
            Inside{" "}
            {baseRegion ? getRegionLabel(baseRegion) : "your base state"},
            clients pay the event price plus the per-km rate. Outside it, they
            pay that event&apos;s price for the state. A booking in more than
            one place pays each of those prices.
            {chargeBy === "style"
              ? " This switches you to charging by event."
              : ""}
          </p>
        </SettingsCard>
      ) : null}

      {enabled && (mode === "distance" || mode === "hybrid") ? (
        <>
        <SettingsSection
          title="Rate"
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={form.distanceTiers.length >= MAX_DISTANCE_RATES}
              onClick={form.addDistanceTier}
            >
              <IconPlus />
              Add
            </Button>
          }
        >
          <SettingsList>
            <RateRow
              id="travel-rate-per-km"
              label="Standard"
              description="Per km, charged as a round trip."
              value={form.ratePerKm}
              onChange={form.setRatePerKm}
              placeholder="0.00"
            />
            {form.distanceTiers.map((tier) => (
              <LongDistanceRateRow
                key={tier.key}
                tierKey={tier.key}
                thresholdKm={tier.overKm}
                onThresholdChange={(value) =>
                  form.updateDistanceTier(tier.key, { overKm: value })
                }
                rate={tier.rate}
                onRateChange={(value) =>
                  form.updateDistanceTier(tier.key, { rate: value })
                }
                onRemove={
                  form.distanceTiers.length > 1
                    ? () => form.removeDistanceTier(tier.key)
                    : undefined
                }
              />
            ))}
          </SettingsList>
          <p className="text-xs text-muted-foreground">
            {longDistanceExample(form.ratePerKm, form.distanceTiers)}
            {mode === "hybrid"
              ? " This rate applies inside your base state."
              : ""}
          </p>
        </SettingsSection>

        <SettingsSection title="Quotation and invoice">
          <GlassRadioGroup
            value={form.showFee ? "show" : "hide"}
            onValueChange={(value) => form.setShowFee(value === "show")}
          >
            <label className={cn(settingsRowClassName, "cursor-pointer")}>
              <IconBadge icon={IconEye} />
              <RowText
                title="Show fee"
                description="Clients see a Travel fee line on the booking quotation and invoice."
              />
              <RadioGroupItem value="show" aria-label="Show fee" />
            </label>
            <label className={cn(settingsRowClassName, "cursor-pointer")}>
              <IconBadge icon={IconEyeOff} />
              <RowText
                title="Hide fee"
                description="The travel fee stays folded into the session or event price."
              />
              <RadioGroupItem value="hide" aria-label="Hide fee" />
            </label>
          </GlassRadioGroup>
          {mode === "hybrid" ? (
            <p className="text-xs text-muted-foreground">
              Show or hide applies to the per-km fee. State prices are always
              listed with the event.
            </p>
          ) : null}
        </SettingsSection>
        </>
      ) : null}

      <SettingsSection title="Out-of-state accommodation & transport">
        <GlassRadioGroup
          value={form.accommodationBy}
          onValueChange={(value) =>
            form.setAccommodationBy(value as AccommodationProvider)
          }
        >
          <label className={cn(settingsRowClassName, "cursor-pointer")}>
            <IconBadge icon={IconBed} />
            <RowText
              title="Provided by me"
              description="You arrange your own stay and transport."
            />
            <RadioGroupItem value="self" aria-label="Provided by me" />
          </label>
          <label className={cn(settingsRowClassName, "cursor-pointer")}>
            <IconBadge icon={IconUserHeart} />
            <RowText
              title="Provided by the client"
              description="Clients outside your base state are told they must provide them."
            />
            <RadioGroupItem value="client" aria-label="Provided by the client" />
          </label>
        </GlassRadioGroup>
        {form.accommodationBy === "client" ? (
          <SettingsCard >
            <p className="text-xs text-muted-foreground">
              {baseRegion
                ? `When a session's venue is outside ${getRegionLabel(baseRegion)}, the client must agree to provide your accommodation and transport before continuing their booking.`
                : "Pick your base location above so your base state can be detected."}
            </p>
          </SettingsCard>
        ) : null}
      </SettingsSection>

      <SettingsSection title="States">
        <Tabs
          value={form.statesTab}
          onValueChange={(value) => form.setStatesTab(value as StatesTab)}
          className="gap-3"
        >
          <TabsList className="grid h-10! w-full grid-cols-2 bg-white/30 shadow-sm ring-1 ring-white/60 backdrop-blur-sm dark:bg-white/10 dark:ring-white/15">
            <TabsTrigger value="areas" className="text-sm">
              Coverage
            </TabsTrigger>
            <TabsTrigger value="travel-days" className="text-sm">
              Block before travel
            </TabsTrigger>
          </TabsList>

          <TabsContent value="areas" className="flex flex-col gap-2">
            <p className="text-xs text-muted-foreground">
              States you take bookings in. Clients with a venue in a state
              that&apos;s off are asked to change location.
              {baseRegion
                ? ` Your base state (${getRegionLabel(baseRegion)}) is always served.`
                : null}
            </p>
            <SettingsList >
              {MALAYSIA_REGIONS.filter(
                (region) => region.id !== baseRegion
              ).map((region) => {
                const served = !unservedRegions.includes(region.id);
                return (
                  <label
                    key={region.id}
                    className={cn(settingsRowClassName, "cursor-pointer py-2.5")}
                  >
                    <RowText
                      title={region.label}
                      description={served ? undefined : "Clients can't book here"}
                    />
                    <Switch
                      checked={served}
                      onCheckedChange={(checked) =>
                        form.setUnservedRegions((current) =>
                          checked
                            ? current.filter((id) => id !== region.id)
                            : [...current, region.id]
                        )
                      }
                      aria-label={`Take bookings in ${region.label}`}
                    />
                  </label>
                );
              })}
            </SettingsList>
          </TabsContent>

          <TabsContent value="travel-days" className="flex flex-col gap-2">
            <p className="text-xs text-muted-foreground">
              For bookings in these states, the day before and after each
              session is blocked so other clients can&apos;t book them. Applies
              once a booking holds its slot (booked, or a request you
              approved). Only states you serve are listed.
            </p>
            {travelDayRegions.length > 0 ? (
              <SettingsList >
                {travelDayRegions.map((region) => (
                  <label
                    key={region.id}
                    className={cn(settingsRowClassName, "cursor-pointer py-2.5")}
                  >
                    <RowText title={region.label} />
                    <Switch
                      checked={bufferRegions.includes(region.id)}
                      onCheckedChange={(checked) =>
                        form.setBufferRegions((current) =>
                          checked
                            ? [...current, region.id]
                            : current.filter((id) => id !== region.id)
                        )
                      }
                      aria-label={`Block travel days for ${region.label}`}
                    />
                  </label>
                ))}
              </SettingsList>
            ) : (
              <SettingsCard >
                <p className="text-muted-foreground">
                  Turn on a state in Coverage to set travel days for it.
                </p>
              </SettingsCard>
            )}
          </TabsContent>
        </Tabs>
      </SettingsSection>
    </>
  );
}
