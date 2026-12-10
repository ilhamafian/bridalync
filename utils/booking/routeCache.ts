import type { LatLng } from "@/schemas/addressSchema";

const BUCKET_MS = 15 * 60 * 1000;

export const ROUTE_CACHE_TTL_MS = 45 * 60 * 1000;
/** Static (traffic-unaware) drive times between two pins change rarely, so cache them for 24h. */
export const STATIC_ROUTE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export function parseRouteDurationSeconds(value: string | undefined): number | null {
  if (!value || !/^\d+(\.\d+)?s$/.test(value)) return null;
  const seconds = Number(value.slice(0, -1));
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

export function departureBucket(departure: Date): number {
  return Math.floor(departure.getTime() / BUCKET_MS);
}

function coord(value: number): string {
  return value.toFixed(5);
}

/** Cache key for one drive. A failed lookup must not be stored under this key. */
export function routeCacheKey(
  origin: LatLng,
  destination: LatLng,
  departure: Date,
  mode: "traffic" | "static" = "traffic"
): string {
  return [
    coord(origin.lat),
    coord(origin.lng),
    coord(destination.lat),
    coord(destination.lng),
    mode === "static" ? "static" : String(departureBucket(departure)),
  ].join("|");
}
