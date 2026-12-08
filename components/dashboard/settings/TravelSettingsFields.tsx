"use client";
import { SettingsCard, SettingsList, GlassRadioGroup } from "@/components/dashboard/GlassCard";

import { useMemo, useState } from "react";
import {
  IconBed,
  IconCar,
  IconEye,
  IconEyeOff,
  IconMap,
  IconMapPin,
  IconRoute,
  IconUserHeart,
} from "@tabler/icons-react";

import { IconBadge, RowText, SettingsSection, settingsRowClassName } from "@/components/dashboard/settings/SettingsUi";
import { LocationMapPicker, MapsProvider } from "@/components/LocationMapPicker";
import { RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useVenueRegions, venueKey } from "@/hooks/use-venue-regions";
import { cn } from "@/lib/utils";
import type { Address } from "@/schemas/addressSchema";
import type {
  AccommodationProvider,
  RegionId,
  TravelMode,
  TravelSetting,
} from "@/schemas/settingSchema";
import { getRegionLabel, MALAYSIA_REGIONS } from "@/utils/booking/regions";
import { LONG_DISTANCE_THRESHOLD_KM } from "@/utils/booking/travel";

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

export function useTravelSettingsForm(initial: TravelSetting) {
  const [saved, setSaved] = useState(initial);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [ratePerKm, setRatePerKm] = useState(
    String(initial.rate_per_km || "")
  );
  const [longDistanceRatePerKm, setLongDistanceRatePerKm] = useState(
    String(initial.long_distance_rate_per_km ?? "")
  );
  const [longDistanceThresholdKm, setLongDistanceThresholdKm] = useState(
    String(initial.long_distance_threshold_km ?? LONG_DISTANCE_THRESHOLD_KM)
  );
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
    setRatePerKm(String(next.rate_per_km || ""));
    setLongDistanceRatePerKm(String(next.long_distance_rate_per_km ?? ""));
    setLongDistanceThresholdKm(
      String(next.long_distance_threshold_km ?? LONG_DISTANCE_THRESHOLD_KM)
    );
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
      const rates = parseDistanceRates(
        ratePerKm,
        longDistanceRatePerKm,
        longDistanceThresholdKm
      );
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
      const rates = parseDistanceRates(
        ratePerKm,
        longDistanceRatePerKm,
        longDistanceThresholdKm
      );
      if ("error" in rates) return rates;
      if (!location) {
        return { error: "Pick a base location on the map." };
      }

      return {
        travel: {
          enabled: true,
          mode: "distance",
          rate_per_km: rates.ratePerKm,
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

  return {
    enabled,
    setEnabled,
    ratePerKm,
    setRatePerKm,
    longDistanceRatePerKm,
    setLongDistanceRatePerKm,
    longDistanceThresholdKm,
    setLongDistanceThresholdKm,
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
  longDistanceRatePerKm: string,
  longDistanceThresholdKm: string
):
  | {
      ratePerKm: number;
      longDistanceRatePerKm: number | null;
      longDistanceThresholdKm: number;
    }
  | { error: string } {
  const parsedRate = Number.parseFloat(ratePerKm);
  if (Number.isNaN(parsedRate) || parsedRate < 0) {
    return { error: "Enter a valid travel rate per km." };
  }

  const longDistanceRaw = longDistanceRatePerKm.trim();
  const parsedLongDistanceRate =
    longDistanceRaw === "" ? null : Number.parseFloat(longDistanceRaw);
  if (
    parsedLongDistanceRate !== null &&
    (Number.isNaN(parsedLongDistanceRate) || parsedLongDistanceRate < 0)
  ) {
    return { error: "Enter a valid rate for longer trips." };
  }

  const thresholdRaw = longDistanceThresholdKm.trim();
  const parsedThreshold =
    thresholdRaw === ""
      ? LONG_DISTANCE_THRESHOLD_KM
      : Number(thresholdRaw);
  if (
    !Number.isInteger(parsedThreshold) ||
    parsedThreshold < 1 ||
    parsedThreshold > MAX_LONG_DISTANCE_THRESHOLD_KM
  ) {
    return {
      error: "Enter a whole number of km for when the higher rate starts.",
    };
  }

  return {
    ratePerKm: parsedRate,
    longDistanceRatePerKm: parsedLongDistanceRate,
    longDistanceThresholdKm: parsedThreshold,
  };
}

/** Example sentence; distances at or under the threshold use the standard rate. */
function longDistanceExample(thresholdRaw: string) {
  const parsed = Number(thresholdRaw.trim());
  const threshold =
    Number.isInteger(parsed) && parsed > 0
      ? parsed
      : LONG_DISTANCE_THRESHOLD_KM;
  const nearKm = Math.min(10, threshold);
  const farKm = threshold + 20;
  return `For example, ${nearKm} km away at RM 1/km adds RM ${nearKm * 2}, and ${farKm} km at RM 1.50/km adds RM ${farKm * 3}.`;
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
  thresholdKm,
  onThresholdChange,
  rate,
  onRateChange,
}: {
  thresholdKm: string;
  onThresholdChange: (value: string) => void;
  rate: string;
  onRateChange: (value: string) => void;
}) {
  return (
    <div
      className={cn(
        settingsRowClassName,
        "hover:bg-transparent dark:hover:bg-transparent"
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
          <label htmlFor="travel-long-distance-km">Over</label>
          <input
            id="travel-long-distance-km"
            type="number"
            min={1}
            max={MAX_LONG_DISTANCE_THRESHOLD_KM}
            step="1"
            inputMode="numeric"
            value={thresholdKm}
            onChange={(event) => onThresholdChange(event.target.value)}
            aria-label="Kilometres before the higher rate"
            className="h-7 w-20 rounded-md border border-border bg-white/60 px-1 text-center text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30 dark:bg-white/5"
          />
          <span>km</span>
        </div>
        <span className="text-xs text-muted-foreground">
          Optional. Replaces the standard rate for the whole trip past this
          distance.
        </span>
      </div>
      <div className="flex h-9 w-32 shrink-0 items-center rounded-md border border-border bg-white/60 px-2 text-sm focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30 dark:bg-white/5">
        <span className="pr-1 text-muted-foreground">RM</span>
        <input
          id="travel-long-distance-rate"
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
        <SettingsSection title="Rate">
          <SettingsList>
            <RateRow
              id="travel-rate-per-km"
              label="Standard"
              description="Per km, charged as a round trip."
              value={form.ratePerKm}
              onChange={form.setRatePerKm}
              placeholder="1.00"
            />
            <LongDistanceRateRow
              thresholdKm={form.longDistanceThresholdKm}
              onThresholdChange={form.setLongDistanceThresholdKm}
              rate={form.longDistanceRatePerKm}
              onRateChange={form.setLongDistanceRatePerKm}
            />
          </SettingsList>
          <p className="text-xs text-muted-foreground">
            {longDistanceExample(form.longDistanceThresholdKm)}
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
