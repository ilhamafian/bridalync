import assert from "node:assert/strict";
import test from "node:test";

import { getOccupiedSlotsFromBookings } from "./availability";
import {
  APPROVED_BOOKING_EXPIRY_MS,
  getApprovedBookingExpiryDate,
  isApprovedBookingExpired,
} from "./expiry";
import { awaitsClientPayment } from "./paymentLink";

const BASE_TIME = new Date("2026-12-11T10:00:00.000Z");

test("getApprovedBookingExpiryDate adds 24 hours to requestApprovedAt", () => {
  const expiry = getApprovedBookingExpiryDate({ requestApprovedAt: BASE_TIME });
  assert.equal(
    expiry?.getTime(),
    BASE_TIME.getTime() + APPROVED_BOOKING_EXPIRY_MS
  );
  assert.equal(getApprovedBookingExpiryDate({}), null);
});

test("isApprovedBookingExpired respects 24h boundary", () => {
  const booking = {
    status: "pending",
    requestApprovedAt: BASE_TIME,
  };

  assert.equal(
    isApprovedBookingExpired(
      booking,
      new Date(BASE_TIME.getTime() + APPROVED_BOOKING_EXPIRY_MS - 1)
    ),
    false
  );
  assert.equal(
    isApprovedBookingExpired(
      booking,
      new Date(BASE_TIME.getTime() + APPROVED_BOOKING_EXPIRY_MS)
    ),
    true
  );
  assert.equal(
    isApprovedBookingExpired(
      booking,
      new Date(BASE_TIME.getTime() + APPROVED_BOOKING_EXPIRY_MS + 60_000)
    ),
    true
  );
});

test("paid bookings and pending manual receipts never expire", () => {
  const past = new Date(BASE_TIME.getTime() + APPROVED_BOOKING_EXPIRY_MS + 1000);

  assert.equal(
    isApprovedBookingExpired(
      { status: "confirmed", requestApprovedAt: BASE_TIME },
      past
    ),
    false
  );
  assert.equal(
    isApprovedBookingExpired(
      { status: "completed", requestApprovedAt: BASE_TIME },
      past
    ),
    false
  );
  assert.equal(
    isApprovedBookingExpired(
      {
        status: "pending",
        requestApprovedAt: BASE_TIME,
        depositPaidAt: BASE_TIME,
      },
      past
    ),
    false
  );
  assert.equal(
    isApprovedBookingExpired(
      {
        status: "pending",
        requestApprovedAt: BASE_TIME,
        collectedRm: 100,
      },
      past
    ),
    false
  );
  assert.equal(
    isApprovedBookingExpired(
      {
        status: "pending",
        requestApprovedAt: BASE_TIME,
        depositVerificationStatus: "pending",
      },
      past
    ),
    false
  );
});

test("bookings without requestApprovedAt are not auto-expired", () => {
  const past = new Date(BASE_TIME.getTime() + APPROVED_BOOKING_EXPIRY_MS + 1000);
  assert.equal(isApprovedBookingExpired({ status: "pending" }, past), false);
});

test("awaitsClientPayment and getOccupiedSlotsFromBookings exclude expired bookings", () => {
  const expiredApproved = {
    status: "pending" as const,
    requestApprovedAt: new Date(Date.now() - APPROVED_BOOKING_EXPIRY_MS - 1000),
    invoice: { balanceRm: 100 },
    sessions: [
      {
        name: "Nikah",
        packageId: "pkg1",
        order: 0,
        status: "scheduled" as const,
        date: new Date("2026-12-20T12:00:00.000Z"),
        time_slot: { startTime: "09:00", endTime: "11:00" },
      },
    ],
  };

  assert.equal(awaitsClientPayment(expiredApproved), false);
  assert.deepEqual(getOccupiedSlotsFromBookings([expiredApproved]), []);
});
