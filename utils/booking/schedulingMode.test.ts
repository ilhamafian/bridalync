import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  getSchedulingMode,
  quotedSessionTimeSlot,
} from "@/utils/booking/schedulingMode";

describe("scheduling mode", () => {
  it("keeps missing and slot accounts on listed time slots", () => {
    assert.equal(getSchedulingMode({}), "slot");
    assert.equal(getSchedulingMode({ scheduling: null }), "slot");
    assert.equal(getSchedulingMode({ scheduling: "slot" }), "slot");
    assert.equal(getSchedulingMode({ scheduling: "dynamic" }), "dynamic");
  });

  it("does not move a slot booking when ready-by is set", () => {
    const submitted = {
      startTime: "11:00",
      endTime: "13:00",
      readyBy: "15:00",
      minutes: 120,
    };
    assert.equal(
      quotedSessionTimeSlot({ scheduling: "slot", legacy: false, ...submitted }),
      null
    );
    assert.equal(
      quotedSessionTimeSlot({
        scheduling: "dynamic",
        legacy: true,
        ...submitted,
      }),
      null
    );
    assert.deepEqual(
      quotedSessionTimeSlot({
        scheduling: "dynamic",
        legacy: false,
        ...submitted,
      }),
      { startTime: "13:00", endTime: "15:00", endsNextDay: false }
    );
  });
});
