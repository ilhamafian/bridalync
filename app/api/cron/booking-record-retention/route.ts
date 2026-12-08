import { NextRequest } from "next/server";

import { purgeExpiredBookingRecords } from "@/utils/account/deleteAccount";
import { createResponse, handleError } from "@/utils/apiHelper";

function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;

  const authHeader = req.headers.get("authorization");
  if (authHeader === `Bearer ${secret}`) return true;

  const cronHeader = req.headers.get("x-cron-secret");
  return cronHeader === secret;
}

async function run(req: NextRequest) {
  try {
    if (!isAuthorized(req)) {
      return createResponse({ error: "Unauthorized" }, 401);
    }
    const result = await purgeExpiredBookingRecords();
    return createResponse({ success: true, ...result });
  } catch (error) {
    return handleError(error);
  }
}

export async function GET(req: NextRequest) {
  return run(req);
}

export async function POST(req: NextRequest) {
  return run(req);
}
