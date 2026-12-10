import { NextRequest } from "next/server";

import { createBooking } from "@/models/Booking";
import {
  manualBookingInputSchema,
  type CreateBookingRequest,
} from "@/schemas/bookingSchema";
import { toIdString } from "@/schemas/objectId";
import { getUserRoles } from "@/schemas/roleSchema";
import { getSchedulingMode } from "@/utils/booking/schedulingMode";
import { isOnboardingComplete } from "@/schemas/userSchema";
import { createResponse, handleError } from "@/utils/apiHelper";
import { getSessionUser } from "@/utils/auth/session";
import {
  assertSessionsAvailable,
  ScheduleRejectedError,
  withScheduleTransaction,
} from "@/utils/booking/availability.server";
import {
  resolveManualBookingParty,
  resolveOptionalInstagram,
} from "@/utils/booking/clientInfo";
import { resolveBookingQuotation } from "@/utils/booking/createBooking";
import { bookingServiceError } from "@/utils/booking/serviceRole.server";
import { serializeBooking } from "@/utils/booking/serializeBooking";
import { parseOutsidePaymentDate } from "@/utils/booking/importedPayment";
import { scheduleBookingCalendarSync } from "@/utils/google/syncBookingCalendar";

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user || !isOnboardingComplete(user.onboarding)) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const username = user.username?.trim().toLowerCase();
    if (!username) {
      return createResponse({ error: "Username is required" }, 400);
    }

    const userId = toIdString(user._id);
    if (!userId) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const body = await req.json();
    const parsed = manualBookingInputSchema.safeParse(body);
    if (!parsed.success) {
      return createResponse({ error: parsed.error.format() }, 400);
    }

    const data = parsed.data;
    if (!data.customEvent && data.packageIds.length < 1) {
      return createResponse({ error: "Choose an event." }, 400);
    }

    let bookerInstagram: string | undefined;
    try {
      bookerInstagram =
        data.instagram !== undefined
          ? resolveOptionalInstagram(data.instagram)
          : undefined;
    } catch (error) {
      return createResponse(
        {
          error:
            error instanceof Error
              ? error.message
              : "Enter a valid Instagram username.",
        },
        400
      );
    }

    let partyResult: ReturnType<typeof resolveManualBookingParty>;
    try {
      partyResult = resolveManualBookingParty(
        data.contact.name,
        data.pax ?? 1,
        data.party,
        bookerInstagram
      );
    } catch (error) {
      return createResponse(
        {
          error:
            error instanceof Error ? error.message : "Check the party details.",
        },
        400
      );
    }

    const quotationInput: CreateBookingRequest = {
      freelancerUsername: username,
      intent: "booking",
      contact: data.contact,
      pax: partyResult.pax,
      packageIds: data.customEvent ? [] : data.packageIds,
      addOns: data.addOns,
      sessions: data.sessions,
      paymentOption: data.paymentOption,
    };

    const serviceError = await bookingServiceError({
      accountRoles: getUserRoles(user),
      serviceRole: data.serviceRole,
      packageId: data.customEvent ? null : data.packageIds[0],
      styleIds: data.sessions.map((session) => session.style?.id),
      customEvent: Boolean(data.customEvent),
    });
    if (serviceError) {
      return createResponse({ error: serviceError }, 400);
    }

    const { invoice, packageNames, sessions, dayMode, paymentOption } =
      await resolveBookingQuotation(userId, quotationInput, {
        relaxPaymentDeadline: true,
        discountedTotalRm: data.totalRm,
        customEvent: data.customEvent,
        customAddOns: data.customAddOns,
        scheduling: getSchedulingMode(user),
      });

    // Paid + a date: the client already paid outside Bridalync. Otherwise a payment link.
    // Omitted status defaults to "confirmed" on the schema, so a date is required to record it.
    let depositPaidAt: Date | undefined;
    if (data.status === "confirmed" && data.paidAt) {
      const paid = parseOutsidePaymentDate(
        data.paidAt,
        new Date(),
        paymentOption === "deposit" ? "deposit date" : "payment date"
      );
      if ("error" in paid) {
        return createResponse({ error: paid.error }, 400);
      }
      depositPaidAt = paid.date;
    }

    const booking = await withScheduleTransaction(async (mongoSession) => {
      const scheduleWarnings = await assertSessionsAvailable(userId, sessions, {
        travelPolicy: "warn",
        mongoSession,
      });
      return createBooking({
      freelancerUsername: username,
      freelancerUserId: userId,
      contact: data.contact,
      pax: partyResult.pax,
      party: partyResult.party,
      ...(partyResult.clientDetails
        ? { clientDetails: partyResult.clientDetails }
        : {}),
      packageIds: data.customEvent ? [] : data.packageIds,
      ...(data.serviceRole ? { serviceRole: data.serviceRole } : {}),
      packageNames,
      ...(data.customEvent ? { customEvent: data.customEvent } : {}),
      ...(data.customAddOns.length > 0
        ? { customAddOns: data.customAddOns }
        : {}),
      dayMode,
      addOnIds: data.addOns.map((addOn) => addOn.id),
      sessions,
      invoice,
      paymentOption,
      ...(scheduleWarnings.length > 0 ? { scheduleWarnings } : {}),
      ...(data.remarks ? { remarks: data.remarks } : {}),
      status: depositPaidAt ? "confirmed" : "pending",
      ...(depositPaidAt
        ? { depositPaidAt, paymentChannel: "manual_transfer" as const }
        : { paymentLinkAt: new Date() }),
    }, { session: mongoSession });
    });
    scheduleBookingCalendarSync(booking._id.toString());

    return createResponse({ booking: serializeBooking(booking) }, 201);
  } catch (error) {
    if (error instanceof ScheduleRejectedError) {
      return createResponse({ error: error.message }, 409);
    }
    if (error instanceof Error) {
      return createResponse({ error: error.message }, 400);
    }
    return handleError(error);
  }
}
