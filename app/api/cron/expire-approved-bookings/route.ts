import { NextRequest } from "next/server";

import { bookingModel } from "@/models/Booking";
import { createResponse, handleError } from "@/utils/apiHelper";
import { APPROVED_BOOKING_EXPIRY_MS } from "@/utils/booking/expiry";

function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;

  const authHeader = req.headers.get("authorization");
  if (authHeader === `Bearer ${secret}`) return true;

  const cronHeader = req.headers.get("x-cron-secret");
  return cronHeader === secret;
}

export async function GET(req: NextRequest) {
  return runExpiry(req);
}

export async function POST(req: NextRequest) {
  return runExpiry(req);
}

async function runExpiry(req: NextRequest) {
  try {
    if (!isAuthorized(req)) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const now = new Date();
    const cutoff = new Date(now.getTime() - APPROVED_BOOKING_EXPIRY_MS);
    const expired = await bookingModel.expireOverdueBookings(now);

    return createResponse(
      {
        expired,
        cutoff: cutoff.toISOString(),
      },
      200
    );
  } catch (error) {
    return handleError(error);
  }
}
