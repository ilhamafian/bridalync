import { z } from "zod";

import { routeCacheModel } from "@/models/RouteCache";
import type { Address, LatLng } from "@/schemas/addressSchema";
import {
  parseRouteDurationSeconds,
  ROUTE_CACHE_TTL_MS,
  routeCacheKey,
  STATIC_ROUTE_CACHE_TTL_MS,
} from "@/utils/booking/routeCache";

const googleRoutesResponseSchema = z.object({
  routes: z
    .array(
      z.object({
        distanceMeters: z.number().nonnegative(),
        duration: z.string().optional(),
        staticDuration: z.string().optional(),
      })
    )
    .min(1),
});

export type DriveLeg = {
  distanceMeters: number;
  durationSeconds: number;
};

function mapsApiKey() {
  return (
    process.env.GOOGLE_MAPS_API_KEY ?? process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
  );
}

async function computeRoute(
  origin: LatLng,
  destination: LatLng,
  options: { departure?: Date; fieldMask: string }
): Promise<z.infer<typeof googleRoutesResponseSchema>["routes"][number]> {
  const apiKey = mapsApiKey();
  if (!apiKey) {
    throw new Error("Google Maps API key is missing.");
  }

  const departure = options.departure;
  const trafficAware =
    departure != null && departure.getTime() > Date.now() + 60_000;
  const googleResponse = await fetch(
    "https://routes.googleapis.com/directions/v2:computeRoutes",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": options.fieldMask,
      },
      body: JSON.stringify({
        origin: {
          location: {
            latLng: { latitude: origin.lat, longitude: origin.lng },
          },
        },
        destination: {
          location: {
            latLng: { latitude: destination.lat, longitude: destination.lng },
          },
        },
        travelMode: "DRIVE",
        routingPreference: trafficAware ? "TRAFFIC_AWARE" : "TRAFFIC_UNAWARE",
        ...(trafficAware && departure
          ? { departureTime: departure.toISOString() }
          : {}),
        languageCode: "en-US",
        units: "METRIC",
      }),
      cache: "no-store",
    }
  );

  if (!googleResponse.ok) {
    console.error("Google Routes API error:", await googleResponse.text());
    throw new Error("Unable to calculate the drive.");
  }

  const parsed = googleRoutesResponseSchema.safeParse(await googleResponse.json());
  if (!parsed.success) {
    console.error("Unexpected Google Routes response:", parsed.error.format());
    throw new Error("Unable to calculate the drive.");
  }
  return parsed.data.routes[0];
}

/**
 * Driving duration between two pins. Traffic is used when `departure` is in
 * the future. A failed lookup throws — it is never reported as zero minutes.
 */
export async function fetchDriveLeg(
  origin: LatLng,
  destination: LatLng,
  departure: Date,
  mode: "traffic" | "static" = "traffic"
): Promise<DriveLeg> {
  const key = routeCacheKey(origin, destination, departure, mode);
  try {
    const cached = await routeCacheModel.findFresh(key);
    if (
      cached &&
      (cached.durationSeconds > 0 || cached.distanceMeters === 0)
    ) {
      return {
        distanceMeters: cached.distanceMeters,
        durationSeconds: cached.durationSeconds,
      };
    }
  } catch (error) {
    console.error("Route cache read failed:", error);
  }

  const route = await computeRoute(origin, destination, {
    departure: mode === "traffic" ? departure : undefined,
    fieldMask: "routes.distanceMeters,routes.duration,routes.staticDuration",
  });
  const durationSeconds =
    parseRouteDurationSeconds(route.duration) ??
    parseRouteDurationSeconds(route.staticDuration);
  if (
    durationSeconds == null ||
    (durationSeconds === 0 && route.distanceMeters > 0)
  ) {
    throw new Error("Unable to estimate travel time.");
  }

  const leg = { distanceMeters: route.distanceMeters, durationSeconds };
  const ttlMs =
    mode === "static" ? STATIC_ROUTE_CACHE_TTL_MS : ROUTE_CACHE_TTL_MS;
  try {
    await routeCacheModel.ensureIndexes().catch(() => undefined);
    await routeCacheModel.save({
      key,
      ...leg,
      expireAt: new Date(Date.now() + ttlMs),
    });
  } catch (error) {
    console.error("Route cache write failed:", error);
  }
  return leg;
}

/** Driving distance via the Google Routes API; throws when it can't be calculated. */
export async function fetchRoadDistanceKm(
  origin: LatLng,
  destination: LatLng
): Promise<number> {
  const route = await computeRoute(origin, destination, {
    fieldMask: "routes.distanceMeters",
  });
  return route.distanceMeters / 1000;
}

/** Road distance from `origin` to each session's venue, one request per unique venue. */
export async function resolveSessionDistancesKm(
  origin: LatLng,
  sessions: Array<{ client_key: string; location?: Address }>
): Promise<Record<string, number>> {
  const byVenue = new Map<string, { destination: LatLng; keys: string[] }>();

  for (const session of sessions) {
    if (!session.location) continue;
    const { lat, lng } = session.location.location;
    const venueKey = `${lat.toFixed(6)},${lng.toFixed(6)}`;
    const venue = byVenue.get(venueKey);
    if (venue) {
      venue.keys.push(session.client_key);
    } else {
      byVenue.set(venueKey, {
        destination: { lat, lng },
        keys: [session.client_key],
      });
    }
  }

  const distances: Record<string, number> = {};
  await Promise.all(
    Array.from(byVenue.values()).map(async ({ destination, keys }) => {
      const distanceKm = await fetchRoadDistanceKm(origin, destination);
      for (const key of keys) distances[key] = distanceKm;
    })
  );

  return distances;
}
