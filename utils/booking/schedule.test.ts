import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { MUA_TIME_SLOTS } from "@/schemas/settingSchema";
import {
  assessStart,
  bookIfFree,
  busyFromDuration,
  busyFromStoredSpan,
  clockFromDuration,
  createSerialQueue,
  deriveSchedule,
  expandBlockOnDate,
  klParts,
  listAvailableStarts,
  listReadyByOptions,
  previousLocatedStop,
  quotationSlotCount,
  resolveSessionDurationMinutes,
  usualSlotLengthMinutes,
  weekdayOfDateKey,
  type BusyInterval,
  type DriveLookup,
  type ScheduleWarning,
} from "@/utils/booking/schedule";

const hours = deriveSchedule(MUA_TIME_SLOTS);

function booking(
  dateKey: string,
  startTime: string,
  endTime: string,
  locationKey: string | null = null
): BusyInterval {
  return busyFromStoredSpan({ dateKey, startTime, endTime, locationKey });
}

const noDrive: DriveLookup = () => ({ status: "unknown" });

describe("working hours and duration", () => {
  it("derives a window from the earliest and latest fixed slots", () => {
    assert.deepEqual(hours, {
      start: "06:00",
      end: "20:00",
      interval_minutes: 30,
      travel_buffer_minutes: 30,
    });
    assert.equal(usualSlotLengthMinutes(MUA_TIME_SLOTS), 120);
  });

  it("offers 11:30 and ends a 120 minute service at 13:30", () => {
    const starts = listAvailableStarts({
      dateKey: "2026-12-10",
      durationMinutes: 120,
      schedule: hours,
      busy: [],
      blockedDates: new Set(),
      travelBufferMinutes: 30,
      travelPolicy: "skip",
    });
    assert.ok(starts.includes("11:30"));
    const readyBy = listReadyByOptions({
      dateKey: "2026-12-10",
      durationMinutes: 120,
      schedule: hours,
      busy: [booking("2026-12-10", "11:30", "13:30")],
      blockedDates: new Set(),
      travelBufferMinutes: 30,
      travelPolicy: "skip",
    });
    const taken = readyBy.find((option) => option.time === "13:30");
    const open = readyBy.find((option) => option.time === "11:00");
    assert.equal(taken?.available, false);
    assert.equal(taken?.startTime, "11:30");
    assert.equal(open?.available, true);
    assert.equal(open?.startTime, "09:00");
    assert.equal(starts[0], "06:00");
    assert.equal(starts.at(-1), "18:00");
    assert.deepEqual(clockFromDuration("11:30", 120), {
      startTime: "11:30",
      endTime: "13:30",
      ends_next_day: false,
    });
  });

  it("rejects a start whose service runs past working hours or midnight", () => {
    const late = assessStart({
      dateKey: "2026-12-10",
      startTime: "19:00",
      durationMinutes: 120,
      schedule: hours,
      busy: [],
      blockedDates: new Set(),
      travelBufferMinutes: 30,
      travelPolicy: "skip",
    });
    assert.equal(late.available, false);
    if (!late.available) assert.equal(late.reason, "outside_hours");

    const midnight = assessStart({
      dateKey: "2026-12-10",
      startTime: "23:30",
      durationMinutes: 60,
      schedule: hours,
      busy: [],
      blockedDates: new Set(),
      travelBufferMinutes: 30,
      travelPolicy: "skip",
    });
    assert.equal(midnight.available, false);
    if (!midnight.available) assert.equal(midnight.reason, "outside_hours");
  });

  it("uses the style duration ahead of the event and session", () => {
    assert.equal(
      resolveSessionDurationMinutes({
        eventDuration: 120,
        sessionDuration: 90,
        styleDuration: 150,
        fallbackMinutes: 120,
      }),
      150
    );
    assert.equal(
      resolveSessionDurationMinutes({
        fallbackMinutes: usualSlotLengthMinutes([]),
      }),
      120
    );
  });
});

describe("overlaps, blocks, and legacy spans", () => {
  it("treats ranges as half-open and blocks the whole stored span", () => {
    const legacy = busyFromStoredSpan({
      dateKey: "2026-12-10",
      startTime: "06:00",
      endTime: "12:00",
    });
    const during = assessStart({
      dateKey: "2026-12-10",
      startTime: "11:30",
      durationMinutes: 60,
      schedule: hours,
      busy: [legacy],
      blockedDates: new Set(),
      travelBufferMinutes: 30,
      travelPolicy: "skip",
    });
    assert.equal(during.available, false);
    if (!during.available) assert.equal(during.reason, "overlap");

    const after = assessStart({
      dateKey: "2026-12-10",
      startTime: "12:00",
      durationMinutes: 60,
      schedule: hours,
      busy: [legacy],
      blockedDates: new Set(),
      travelBufferMinutes: 30,
      travelPolicy: "skip",
    });
    assert.equal(after.available, true);
    assert.equal(quotationSlotCount({ legacy: true, slotCount: 3 }), 3);
    assert.equal(quotationSlotCount({ legacy: false, slotCount: 3 }), 1);
  });

  it("keeps a manual block and a blocked date unavailable", () => {
    const lunch = expandBlockOnDate(
      {
        start: new Date("2026-12-10T04:00:00.000Z"),
        end: new Date("2026-12-10T05:00:00.000Z"),
      },
      "2026-12-10"
    );
    assert.ok(lunch);
    const blocked = assessStart({
      dateKey: "2026-12-10",
      startTime: "11:30",
      durationMinutes: 120,
      schedule: hours,
      busy: lunch ? [lunch] : [],
      blockedDates: new Set(),
      travelBufferMinutes: 30,
      travelPolicy: "skip",
    });
    assert.equal(blocked.available, false);

    const dayOff = assessStart({
      dateKey: "2026-12-10",
      startTime: "11:30",
      durationMinutes: 60,
      schedule: hours,
      busy: [],
      blockedDates: new Set(["2026-12-10"]),
      travelBufferMinutes: 30,
      travelPolicy: "skip",
    });
    assert.equal(dayOff.available, false);
    if (!dayOff.available) assert.equal(dayOff.reason, "blocked_date");
  });

  it("repeats a weekly block only on the chosen weekdays", () => {
    assert.equal(weekdayOfDateKey("2026-12-10"), 4);
    const series = {
      start: new Date("2026-12-10T04:00:00.000Z"),
      end: new Date("2026-12-10T05:00:00.000Z"),
      recurrence: { frequency: "weekly" as const, weekdays: [4] },
    };
    assert.ok(expandBlockOnDate(series, "2026-12-17"));
    assert.equal(expandBlockOnDate(series, "2026-12-11"), null);
  });

  it("rejects a second session that overlaps the first", () => {
    const first = busyFromDuration("2026-12-10", "09:00", 120);
    const clash = assessStart({
      dateKey: "2026-12-10",
      startTime: "10:30",
      durationMinutes: 60,
      schedule: hours,
      busy: [],
      ownSessions: [first],
      blockedDates: new Set(),
      travelBufferMinutes: 30,
      travelPolicy: "skip",
    });
    assert.equal(clash.available, false);
    if (!clash.available) assert.equal(clash.reason, "overlap");
  });
});

describe("travel gaps", () => {
  const previous = booking("2026-12-10", "09:00", "11:00", "3.073800,101.518300");
  const drive: DriveLookup = () => ({ status: "ok", driveMinutes: 45 });

  function tight(policy: "hide" | "warn") {
    return assessStart({
      dateKey: "2026-12-10",
      startTime: "12:00",
      durationMinutes: 60,
      schedule: hours,
      busy: [previous],
      blockedDates: new Set(),
      locationKey: "2.926400,101.696400",
      travelBufferMinutes: 30,
      travelPolicy: policy,
      drive,
    });
  }

  it("hides a 60 minute gap when 75 minutes are required", () => {
    const hidden = tight("hide");
    assert.equal(hidden.available, false);
    if (!hidden.available) {
      assert.equal(hidden.reason, "travel");
      assert.equal(hidden.warnings[0]?.driveMinutes, 45);
      assert.equal(hidden.warnings[0]?.availableMinutes, 60);
    }
    const warned = tight("warn");
    assert.equal(warned.available, true);
    if (warned.available) assert.equal(warned.warnings[0]?.code, "tight_travel");
  });

  it("lets a request through when the drive only shortens the buffer", () => {
    const previousStop = booking("2026-12-21", "08:00", "10:00", "kajang");
    const warned = assessStart({
      dateKey: "2026-12-21",
      startTime: "10:30",
      durationMinutes: 120,
      schedule: hours,
      busy: [previousStop],
      blockedDates: new Set(),
      locationKey: "klang",
      travelBufferMinutes: 20,
      travelPolicy: "warn",
      drive: () => ({ status: "ok", driveMinutes: 20 }),
    });
    assert.equal(warned.available, true);
    if (warned.available) {
      assert.equal(warned.warnings[0]?.code, "tight_travel");
      assert.equal(warned.warnings[0]?.availableMinutes, 30);
      assert.equal(warned.warnings[0]?.driveMinutes, 20);
    }
  });

  it("rejects a request when the drive runs past the start", () => {
    const previousStop = booking("2026-12-21", "08:00", "10:00", "kajang");
    const rejected = assessStart({
      dateKey: "2026-12-21",
      startTime: "10:00",
      durationMinutes: 120,
      schedule: hours,
      busy: [previousStop],
      blockedDates: new Set(),
      locationKey: "klang",
      travelBufferMinutes: 30,
      travelPolicy: "warn",
      drive: () => ({ status: "ok", driveMinutes: 62 }),
    });
    assert.equal(rejected.available, false);
    if (!rejected.available) assert.equal(rejected.reason, "travel");
  });

  it("uses the nearest earlier stop inside the travel window", () => {
    const candidate = booking("2026-12-21", "09:00", "11:00", "venue");
    const near = booking("2026-12-21", "06:00", "08:00", "previous");
    const far = booking("2026-12-10", "09:00", "11:00", "old");
    const later = booking("2026-12-21", "14:00", "16:00", "later");
    const found = previousLocatedStop(candidate, [far, later, near]);
    assert.equal(found?.stop.locationKey, "previous");
    assert.equal(found?.gapMinutes, 60);
    assert.equal(previousLocatedStop(candidate, [far]), null);
  });

  it("does not treat a failed estimate as zero travel", () => {
    const failed = assessStart({
      dateKey: "2026-12-10",
      startTime: "12:00",
      durationMinutes: 60,
      schedule: hours,
      busy: [previous],
      blockedDates: new Set(),
      locationKey: "2.926400,101.696400",
      travelBufferMinutes: 30,
      travelPolicy: "hide",
      drive: noDrive,
    });
    assert.equal(failed.available, false);
    if (!failed.available) assert.equal(failed.reason, "travel_unknown");

    const allowed = assessStart({
      dateKey: "2026-12-10",
      startTime: "12:00",
      durationMinutes: 60,
      schedule: hours,
      busy: [previous],
      blockedDates: new Set(),
      locationKey: "2.926400,101.696400",
      travelBufferMinutes: 30,
      travelPolicy: "warn",
      drive: noDrive,
    });
    assert.equal(allowed.available, true);
    const warning: ScheduleWarning | undefined = allowed.available
      ? allowed.warnings[0]
      : undefined;
    assert.equal(warning?.code, "travel_unknown");
  });

  it("skips travel when both stops are the same pin", () => {
    const same = assessStart({
      dateKey: "2026-12-10",
      startTime: "12:00",
      durationMinutes: 60,
      schedule: hours,
      busy: [previous],
      blockedDates: new Set(),
      locationKey: "3.073800,101.518300",
      travelBufferMinutes: 30,
      travelPolicy: "hide",
      drive,
    });
    assert.equal(same.available, true);
    if (same.available) assert.equal(same.warnings.length, 0);
  });
});

describe("timezone and concurrent holds", () => {
  it("reads Kuala Lumpur local time across midnight UTC", () => {
    const parts = klParts(new Date("2026-12-10T16:30:00.000Z"));
    assert.equal(parts.dateKey, "2026-12-11");
    assert.equal(parts.minutes, 30);
    assert.equal(parts.weekday, 5);
  });

  it("lets only one of two overlapping attempts take the range", async () => {
    const ranges: Array<{ absStart: number; absEnd: number }> = [];
    const queue = createSerialQueue();
    const next = { absStart: 600, absEnd: 720 };
    const results = await Promise.all([
      bookIfFree(ranges, next, queue),
      bookIfFree(ranges, { ...next }, queue),
    ]);
    assert.deepEqual(results.sort(), [false, true]);
    assert.equal(ranges.length, 1);
  });
});
