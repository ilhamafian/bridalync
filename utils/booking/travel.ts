import { isSameDay } from "date-fns";

import type { Address } from "@/schemas/addressSchema";
import type { SessionForm } from "@/schemas/sessionSchema";
import type { TimeSlot } from "@/schemas/settingSchema";
import { getSlotIndexRange } from "@/utils/booking/slots";

function parseClock(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return 0;
  return hours * 60 + minutes;
}

export type TravelSessionInput = Pick<
  SessionForm,
  "client_key" | "date" | "time_slot"
> & {
  location?: Address;
};

function buildLocationKey(location: Address["location"]): string {
  return `${location.lat.toFixed(6)},${location.lng.toFixed(6)}`;
}

function sortSessionsForTravel(
  sessions: TravelSessionInput[],
  timeSlots: TimeSlot[]
): TravelSessionInput[] {
  return [...sessions].sort((left, right) => {
    const dateDiff = left.date.getTime() - right.date.getTime();
    if (dateDiff !== 0) return dateDiff;

    const leftIndex = getSlotIndexRange(left.time_slot, timeSlots)?.first;
    const rightIndex = getSlotIndexRange(right.time_slot, timeSlots)?.first;
    if (leftIndex != null && rightIndex != null) return leftIndex - rightIndex;
    return left.time_slot.startTime.localeCompare(right.time_slot.startTime);
  });
}

function canShareTravelCharge(
  previous: TravelSessionInput,
  current: TravelSessionInput,
  timeSlots: TimeSlot[]
): boolean {
  if (!previous.location || !current.location) return false;
  if (!isSameDay(previous.date, current.date)) return false;
  if (
    buildLocationKey(previous.location.location) !==
    buildLocationKey(current.location.location)
  ) {
    return false;
  }

  const previousRange = getSlotIndexRange(previous.time_slot, timeSlots);
  const currentRange = getSlotIndexRange(current.time_slot, timeSlots);

  if (previousRange && currentRange) {
    return currentRange.first === previousRange.last + 1;
  }

  return (
    parseClock(current.time_slot.startTime) === parseClock(previous.time_slot.endTime)
  );
}

/** Sessions that share one round-trip travel charge. */
export function groupSessionsForTravelCharge(
  sessions: TravelSessionInput[],
  timeSlots: TimeSlot[]
): TravelSessionInput[][] {
  const sessionsWithLocation = sessions.filter((session) => session.location);
  if (sessionsWithLocation.length === 0) return [];

  const sortedSessions = sortSessionsForTravel(sessionsWithLocation, timeSlots);
  const groups: TravelSessionInput[][] = [[sortedSessions[0]]];

  for (const session of sortedSessions.slice(1)) {
    const currentGroup = groups[groups.length - 1];
    const previousSession = currentGroup[currentGroup.length - 1];

    if (canShareTravelCharge(previousSession, session, timeSlots)) {
      currentGroup.push(session);
      continue;
    }

    groups.push([session]);
  }

  return groups;
}

function roundUpTravelFeeRm(amount: number): number {
  return Math.ceil(amount * 10) / 10;
}

/** Default one-way distance above which a single legacy long-distance rate applies. */
export const LONG_DISTANCE_THRESHOLD_KM = 100;

/** Stored threshold, or 100 km when the stylist hasn't set one. */
export function getLongDistanceThresholdKm(thresholdKm?: number) {
  return thresholdKm != null &&
    Number.isFinite(thresholdKm) &&
    thresholdKm > 0
    ? thresholdKm
    : LONG_DISTANCE_THRESHOLD_KM;
}

/** One extra per-km rate. Past `overKm`, it replaces the standard rate for the whole trip. */
export type TravelDistanceRate = {
  overKm: number;
  ratePerKm: number;
};

/**
 * Extra rates from settings. `distance_rates` (including an empty list) is the
 * source of truth once saved. Older settings fall back to the single
 * long-distance rate.
 */
export function getDistanceRates(travel: {
  long_distance_rate_per_km?: number | null;
  long_distance_threshold_km?: number;
  distance_rates?: { over_km: number; rate_per_km: number }[] | null;
}): TravelDistanceRate[] {
  if (travel.distance_rates) {
    return [...travel.distance_rates]
      .sort((left, right) => left.over_km - right.over_km)
      .map((tier) => ({ overKm: tier.over_km, ratePerKm: tier.rate_per_km }));
  }
  if (
    travel.long_distance_rate_per_km != null &&
    Number.isFinite(travel.long_distance_rate_per_km)
  ) {
    return [
      {
        overKm: getLongDistanceThresholdKm(travel.long_distance_threshold_km),
        ratePerKm: travel.long_distance_rate_per_km,
      },
    ];
  }
  return [];
}

export type CalculateTravelFeeInput = {
  sessions: TravelSessionInput[];
  timeSlots: TimeSlot[];
  ratePerKm: number;
  longDistanceRatePerKm?: number;
  /** One-way km. Missing = `LONG_DISTANCE_THRESHOLD_KM`. Used when `distanceRates` is omitted. */
  longDistanceThresholdKm?: number;
  /** Extra rates. An empty list means no extra rate. Omitted = the single long-distance fields. */
  distanceRates?: TravelDistanceRate[];
  distanceKmBySessionKey: Record<string, number | undefined>;
};

export function getTravelRatePerKm(
  distanceKm: number,
  ratePerKm: number,
  longDistanceRatePerKm?: number,
  longDistanceThresholdKm?: number,
  distanceRates?: TravelDistanceRate[]
) {
  const tiers = [
    ...(distanceRates ??
      (longDistanceRatePerKm != null
        ? [
            {
              overKm: getLongDistanceThresholdKm(longDistanceThresholdKm),
              ratePerKm: longDistanceRatePerKm,
            },
          ]
        : [])),
  ].sort((left, right) => left.overKm - right.overKm);

  let rate = ratePerKm;
  for (const tier of tiers) {
    if (distanceKm > tier.overKm) rate = tier.ratePerKm;
  }
  return rate;
}

/** Round-trip travel fee: distanceKm × 2 × rate, grouped by slot/location rules. */
export function calculateTravelFeeRm(input: CalculateTravelFeeInput): number {
  const groups = groupSessionsForTravelCharge(
    input.sessions,
    input.timeSlots
  );

  let total = 0;

  for (const group of groups) {
    const distanceKm = input.distanceKmBySessionKey[group[0].client_key];
    if (distanceKm == null) continue;

    total +=
      distanceKm *
      2 *
      getTravelRatePerKm(
        distanceKm,
        input.ratePerKm,
        input.longDistanceRatePerKm,
        input.longDistanceThresholdKm,
        input.distanceRates
      );
  }

  return roundUpTravelFeeRm(total);
}
