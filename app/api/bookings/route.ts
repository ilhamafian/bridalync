import { put } from "@vercel/blob";
import { NextRequest } from "next/server";
import { z } from "zod";

import { bookingModel, createBooking } from "@/models/Booking";
import { SettingModel } from "@/models/Setting";
import { createBookingRequestSchema } from "@/schemas/bookingSchema";
import { paymentSettingSchema, hasManualTransferDetails } from "@/schemas/settingSchema";
import { createResponse, handleError } from "@/utils/apiHelper";
import {
  assertSessionsAvailable,
  publicScheduleErrorMessage,
  ScheduleRejectedError,
  withScheduleTransaction,
} from "@/utils/booking/availability.server";
import { resolveBookingParty } from "@/utils/booking/clientInfo";
import {
  resolveBookingQuotation,
  resolveFreelancerForBooking,
} from "@/utils/booking/createBooking";
import { requiresEventStyleChoice } from "@/utils/booking/styleExtras";
import { loadStyleCatalog } from "@/utils/booking/styleCatalog.server";
import { getUserRoles, matchesServiceRole } from "@/schemas/roleSchema";
import { getSchedulingMode } from "@/utils/booking/schedulingMode";
import { bookingServiceError } from "@/utils/booking/serviceRole.server";
import { getBookingById, markBookingPaymentFailed } from "@/utils/bookings";
import { prepareFileForUpload } from "@/utils/image/upload";
import { RECEIPT_ALLOWED_TYPES } from "@/utils/payment/manualTransfer";
import { notifyNewClientBooking } from "@/utils/push/bookingNotifications";
import { runAfterResponse } from "@/utils/runAfterResponse";
import {
  isAccountReadyForClientCharges,
  retrieveConnectedAccount,
} from "@/utils/stripe/connect";
import { freelancerExists } from "@/utils/users";

async function parseBookingBody(req: NextRequest) {
  const contentType = req.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    const formData = await req.formData();
    const payloadRaw = formData.get("payload");
    if (typeof payloadRaw !== "string") {
      return {
        error: createResponse({ error: "Missing booking payload." }, 400),
      };
    }

    let json: unknown;
    try {
      json = JSON.parse(payloadRaw);
    } catch {
      return {
        error: createResponse({ error: "Invalid booking payload." }, 400),
      };
    }

    const receipt = formData.get("receipt");
    return {
      body: json,
      receipt: receipt instanceof File ? receipt : null,
    };
  }

  return { body: await req.json(), receipt: null };
}

export async function POST(req: NextRequest) {
  let createdBookingId: string | null = null;

  try {
    const parsedRequest = await parseBookingBody(req);
    if ("error" in parsedRequest && parsedRequest.error) {
      return parsedRequest.error;
    }

    const { body, receipt } = parsedRequest;
    const parsed = createBookingRequestSchema.safeParse(body);

    if (!parsed.success) {
      return createResponse({ error: parsed.error.format() }, 400);
    }

    const data = parsed.data;
    const exists = await freelancerExists(data.freelancerUsername);

    if (!exists) {
      return createResponse({ error: "Freelancer not found" }, 404);
    }

    const freelancer = await resolveFreelancerForBooking(data.freelancerUsername);
    if (!freelancer) {
      return createResponse({ error: "Freelancer not found" }, 404);
    }

    const settings = await new SettingModel().findSettingsByUserId(
      freelancer.userId
    );
    const paymentSettings = paymentSettingSchema.parse(settings?.payment ?? {});
    const paymentMethod = paymentSettings.method;
    /** The stylist approves first; the client pays from the booking page afterwards. */
    const isRequest =
      data.intent === "booking" && settings?.booking_requests === true;

    if (data.intent === "booking") {
      if (paymentMethod === "payment_gateway") {
        if (!freelancer.user.stripe_account_id) {
          return createResponse(
            { error: "This stylist is not ready to accept bookings yet." },
            503
          );
        }

        const account = await retrieveConnectedAccount(
          freelancer.user.stripe_account_id
        );
        if (!isAccountReadyForClientCharges(account)) {
          return createResponse(
            { error: "This stylist cannot accept payments yet." },
            503
          );
        }
      } else if (!hasManualTransferDetails(paymentSettings)) {
        return createResponse(
          {
            error:
              "This stylist has not set up manual transfer details yet. Try again later or contact them.",
          },
          503
        );
      } else if (!receipt && !isRequest) {
        return createResponse(
          { error: "Payment receipt is required for manual transfer." },
          400
        );
      }
    }

    if (receipt && !isRequest) {
      if (!RECEIPT_ALLOWED_TYPES.has(receipt.type)) {
        return createResponse(
          { error: "Upload a JPEG, PNG, WebP, or GIF receipt." },
          400
        );
      }
    }

    let partyResult: ReturnType<typeof resolveBookingParty>;
    try {
      partyResult = resolveBookingParty(
        settings?.client_info,
        data.contact.name,
        data.pax ?? 1,
        data.party,
        data.clientDetails
      );
    } catch (error) {
      return createResponse(
        {
          error:
            error instanceof Error ? error.message : "Check your details and try again.",
        },
        400
      );
    }

    const accountRoles = getUserRoles(freelancer.user);
    const serviceError = await bookingServiceError({
      accountRoles,
      serviceRole: data.serviceRole,
      packageId: data.packageIds[0],
      styleIds: data.sessions.map((session) => session.style?.id),
    });
    if (serviceError) {
      return createResponse({ error: serviceError }, 400);
    }

    const serviceRole =
      data.serviceRole && accountRoles.includes(data.serviceRole)
        ? data.serviceRole
        : accountRoles[0];
    const catalog = await loadStyleCatalog(freelancer.userId, accountRoles);
    const serviceStyles = serviceRole
      ? catalog.filter(
          (style) =>
            (style.kind === "look" && serviceRole === "makeupartist") ||
            matchesServiceRole(style.role, serviceRole, accountRoles)
        )
      : catalog;
    // Charging by event, clients still pick a look, a hairstyle, or a style once some carry an extra.
    const requireSessionStyle =
      data.sessions.some((session) => !session.style) &&
      requiresEventStyleChoice(serviceRole, serviceStyles);

    const { invoice, packageNames, sessions, dayMode, paymentOption } =
      await resolveBookingQuotation(
        freelancer.userId,
        { ...data, pax: partyResult.pax },
        {
          enforceServiceArea: true,
          requireSessionStyle,
          scheduling: getSchedulingMode(freelancer.user),
        }
      );

    const isManualBooking =
      data.intent === "booking" &&
      !isRequest &&
      paymentMethod === "manual_transfer";

    const travelPolicy = isRequest ? "warn" : "hide";
    let scheduleWarnings: Awaited<ReturnType<typeof assertSessionsAvailable>> = [];
    const booking = await withScheduleTransaction(async (mongoSession) => {
      scheduleWarnings = await assertSessionsAvailable(
        freelancer.userId,
        sessions,
        {
          requireListedSlots: true,
          applyTravelBuffers: true,
          travelPolicy,
          mongoSession,
        }
      );
      return createBooking({
      freelancerUsername: data.freelancerUsername.toLowerCase(),
      freelancerUserId: freelancer.userId,
      contact: data.contact,
      pax: partyResult.pax,
      party: partyResult.party,
      ...(partyResult.clientDetails
        ? { clientDetails: partyResult.clientDetails }
        : {}),
      packageIds: data.packageIds,
      ...(data.serviceRole ? { serviceRole: data.serviceRole } : {}),
      packageNames,
      dayMode,
      addOnIds: data.addOns.map((addOn) => addOn.id),
      sessions,
      invoice,
      paymentOption,
      ...(scheduleWarnings.length > 0 ? { scheduleWarnings } : {}),
      status: isRequest
        ? "requested"
        : data.intent === "booking"
          ? "pending"
          : "enquiry",
      ...(data.intent === "booking" && !isRequest
        ? {
            paymentChannel: paymentMethod,
            ...(isManualBooking
              ? { depositVerificationStatus: "pending" as const }
              : {}),
          }
        : {}),
    }, { session: mongoSession });
    });

    createdBookingId = booking._id.toString();

    if (isManualBooking && receipt) {
      const prepared = await prepareFileForUpload(receipt);
      const blob = await put(
        `payment-receipts/${createdBookingId}/${prepared.fileName}`,
        prepared.data,
        {
          access: "public",
          addRandomSuffix: true,
          contentType: prepared.contentType,
        }
      );

      await bookingModel.update(
        createdBookingId,
        { depositReceiptUrl: blob.url },
        z.object({ depositReceiptUrl: z.string() })
      );
    }

    const persisted = await getBookingById(createdBookingId);
    if (
      persisted &&
      (persisted.status === "enquiry" || isRequest || isManualBooking)
    ) {
      runAfterResponse("New booking push", () =>
        notifyNewClientBooking(persisted)
      );
    }

    return createResponse(
      {
        id: createdBookingId,
        status: booking.status,
        invoice: booking.invoice,
        paymentChannel: paymentMethod,
        requiresCheckout:
          data.intent === "booking" && !isRequest && !isManualBooking,
      },
      201
    );
  } catch (error) {
    if (error instanceof ScheduleRejectedError) {
      return createResponse(
        {
          error: publicScheduleErrorMessage(error),
          code: "schedule_conflict",
          reason: error.reason ?? null,
        },
        409
      );
    }
    if (createdBookingId) {
      try {
        await markBookingPaymentFailed(createdBookingId);
      } catch (cleanupError) {
        console.error("Failed to roll back booking after error:", cleanupError);
      }
    }
    return handleError(error);
  }
}
