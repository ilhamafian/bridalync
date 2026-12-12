import type { Address } from "@/schemas/addressSchema";
import type { SessionForm } from "@/schemas/sessionSchema";

type SessionSummaryFields = Pick<SessionForm, "name" | "date" | "time_slot">;

function toSessionDate(value: SessionSummaryFields["date"] | string): Date {
  return value instanceof Date ? value : new Date(value);
}

export function formatSessionSummary(
  session: SessionSummaryFields,
  locale = "en-GB"
): string {
  const dateStr = toSessionDate(session.date).toLocaleDateString(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return `${session.name} — ${dateStr}, ${session.time_slot.startTime} – ${session.time_slot.endTime}`;
}

const PLACEHOLDER_LOCATION_NAMES = new Set([
  "Pinned on map",
  "Selected location",
  "Travel not enabled",
]);

function getVenueName(
  location: Pick<Address, "displayName">
): string | null {
  const name = location.displayName?.trim();
  if (!name || PLACEHOLDER_LOCATION_NAMES.has(name)) return null;
  return name;
}

function componentByType(
  components: Address["addressComponents"] | undefined,
  type: string
): string | null {
  const value = components
    ?.find((component) => component.types.includes(type))
    ?.longText.trim();
  return value || null;
}

/** City or area, for compact day-timeline rows ("Travel to Putrajaya"). */
export function shortPlaceName(
  location:
    | Pick<Address, "formattedAddress" | "displayName" | "addressComponents">
    | null
    | undefined
): string | null {
  if (!location) return null;
  const fromComponents =
    componentByType(location.addressComponents, "locality") ??
    componentByType(location.addressComponents, "postal_town") ??
    componentByType(location.addressComponents, "sublocality_level_1") ??
    componentByType(location.addressComponents, "administrative_area_level_2");
  if (fromComponents) return fromComponents;
  const venue = getVenueName(location);
  if (venue && !venue.includes(",")) return venue;
  const parts = location.formattedAddress
    .split(",")
    .map((part) => part.trim().replace(/^\d{5}\s+/, ""))
    .filter(
      (part) =>
        part.length > 0 &&
        !/^malaysia$/i.test(part) &&
        !/^wilayah persekutuan/i.test(part)
    );
  return parts[parts.length - 2] ?? parts[parts.length - 1] ?? venue;
}

/** Venue and area, for the day timeline ("Ghazi House, Hulu Langat"). */
export function detailedPlaceName(
  location:
    | Pick<Address, "formattedAddress" | "displayName" | "addressComponents">
    | null
    | undefined
): string | null {
  if (!location) return null;
  const area = shortPlaceName(location);
  const venue = getVenueName(location);
  if (!venue) return area;
  if (!area || venue.toLowerCase().includes(area.toLowerCase())) return venue;
  return `${venue}, ${area}`;
}

export function formatLocationAddress(
  location: Pick<Address, "formattedAddress" | "displayName">
): string {
  const venue = getVenueName(location);
  const address = location.formattedAddress.trim();

  if (!venue) return address;
  if (address === venue || address.startsWith(`${venue},`)) return address;

  return `${venue}, ${address}`;
}

/** Address, prefixed when the client is coming to the stylist's place. */
export function formatWalkInAddress(
  location: Pick<Address, "formattedAddress" | "displayName">,
  walkIn: boolean | undefined,
  walkInLabel = "Walk-in"
): string {
  const address = formatLocationAddress(location);
  return walkIn ? `${walkInLabel} · ${address}` : address;
}
