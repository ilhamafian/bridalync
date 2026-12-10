import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  departureBucket,
  parseRouteDurationSeconds,
  routeCacheKey,
} from "@/utils/booking/routeCache";

describe("route cache", () => {
  it("parses a Routes duration and rejects a missing one", () => {
    assert.equal(parseRouteDurationSeconds("2700s"), 2700);
    assert.equal(parseRouteDurationSeconds("45.5s"), 45.5);
    assert.equal(parseRouteDurationSeconds(undefined), null);
    assert.equal(parseRouteDurationSeconds("0"), null);
  });

  it("buckets departure time so a moved booking misses the cache", () => {
    const origin = { lat: 3.07381, lng: 101.51831 };
    const destination = { lat: 2.92641, lng: 101.69644 };
    const first = new Date("2026-12-10T03:00:00.000Z");
    const sameBucket = new Date("2026-12-10T03:10:00.000Z");
    const later = new Date("2026-12-10T03:20:00.000Z");
    assert.equal(departureBucket(first), departureBucket(sameBucket));
    assert.notEqual(departureBucket(first), departureBucket(later));
    assert.equal(
      routeCacheKey(origin, destination, first),
      routeCacheKey(
        { lat: 3.073814, lng: 101.518309 },
        destination,
        sameBucket
      )
    );
    assert.notEqual(
      routeCacheKey(origin, destination, first),
      routeCacheKey(origin, destination, later)
    );
  });
});
