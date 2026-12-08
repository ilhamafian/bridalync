import { NextRequest } from "next/server";

import { bookingModel } from "@/models/Booking";
import { SettingModel } from "@/models/Setting";
import { toIdString } from "@/schemas/objectId";
import { isOnboardingComplete } from "@/schemas/userSchema";
import { createResponse, handleError } from "@/utils/apiHelper";
import { getSessionUser } from "@/utils/auth/session";
import { serializeBooking } from "@/utils/booking/serializeBooking";
import {
  generateMonthlyStatementPdf,
  monthlyStatementFilename,
} from "@/utils/payments/generateMonthlyStatementPdf";
import {
  getPayments,
  getPaymentsInMonth,
  getStatementRows,
  parseMonthKey,
} from "@/utils/payments";

export const runtime = "nodejs";

const PLACEHOLDER_REGISTRATION = "1234567890";

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    const userId =
      user && isOnboardingComplete(user.onboarding)
        ? toIdString(user._id)
        : null;
    if (!user || !userId) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const monthKey = req.nextUrl.searchParams.get("month")?.trim() ?? "";
    const monthStart = parseMonthKey(monthKey);
    const currentMonth = new Date();
    currentMonth.setDate(1);
    currentMonth.setHours(0, 0, 0, 0);
    if (!monthStart || monthStart.getTime() > currentMonth.getTime()) {
      return createResponse({ error: "Choose a month to download." }, 400);
    }

    const [bookings, settings] = await Promise.all([
      bookingModel.find({ freelancerUserId: userId }),
      new SettingModel().findSettingsByUserId(userId),
    ]);

    const serialized = bookings.map(serializeBooking);
    const payments = getPaymentsInMonth(getPayments(serialized), monthStart);
    const rows = getStatementRows(serialized, monthStart);
    const businessName =
      settings?.invoice?.company_name?.trim() ||
      user.name?.trim() ||
      user.username?.trim() ||
      "Statement";
    const stylistName = user.name?.trim() || user.username?.trim() || businessName;
    const registration = settings?.invoice?.company_registration_number?.trim();

    const pdf = await generateMonthlyStatementPdf({
      businessName,
      stylistName,
      registration:
        registration && registration !== PLACEHOLDER_REGISTRATION
          ? registration
          : null,
      monthStart,
      payments,
      rows,
    });

    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${monthlyStatementFilename(monthStart)}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
