import { NextRequest } from "next/server";

import { SettingModel } from "@/models/Setting";
import { UserModel } from "@/models/User";
import {
  deleteBooking,
  expireBookingIfNeeded,
  getBookingById,
  updateBookingStatus,
  updateDashboardBooking,
} from "@/utils/bookings";
import { isApprovedBookingExpired } from "@/utils/booking/expiry";
import {
  dashboardBookingUpdateSchema,
  isCalendarImport,
  rescheduleSessionSchema,
  updateBookingStatusSchema,
  type Booking,
} from "@/schemas/bookingSchema";
import { toIdString } from "@/schemas/objectId";
import { getUserRoles } from "@/schemas/roleSchema";
import { getSchedulingMode } from "@/utils/booking/schedulingMode";
import { isOnboardingComplete } from "@/schemas/userSchema";
import { createResponse, handleError } from "@/utils/apiHelper";
import { getSessionUser } from "@/utils/auth/session";
import {
  getBookingParty,
  getBookingPax,
  resolveManualBookingParty,
  resolveOptionalInstagram,
} from "@/utils/booking/clientInfo";
import {
  resolveBookingQuotation,
  type BookingQuotationInput,
} from "@/utils/booking/createBooking";
import { serializeBooking } from "@/utils/booking/serializeBooking";
import { bookingServiceError } from "@/utils/booking/serviceRole.server";
import { normalizeSessionDate } from "@/utils/booking/availability";
import {
  assertSessionsAvailable,
  ScheduleRejectedError,
} from "@/utils/booking/availability.server";
import {
  buildImportedPayment,
  importedInvoiceLabel,
} from "@/utils/booking/importedPayment";
import { GOOGLE_IMPORT_PACKAGE_ID } from "@/utils/google/calendar";
import { toClientFacingBooking } from "@/utils/booking/publicClientBooking";

/** Keeps answers and the moodboard; a blank Instagram username removes only that field. */
function withInstagram(
  existing: Booking["clientDetails"],
  raw: string | undefined
): Booking["clientDetails"] {
  const username = resolveOptionalInstagram(raw);
  const next = { ...(existing ?? {}) };
  if (username) next.instagram = username;
  else delete next.instagram;
  if (
    !next.instagram &&
    !(next.answers && next.answers.length > 0) &&
    !(next.moodboardUrls && next.moodboardUrls.length > 0)
  ) {
    return null;
  }
  return next;
}

const UNPAID_STATUSES = new Set<Booking["status"]>([
  "requested",
  "pending",
  "failed",
  "enquiry",
  "expired",
]);

async function getAuthorizedOwnerId() {
  const user = await getSessionUser();
  if (!user || !isOnboardingComplete(user.onboarding)) {
    return null;
  }
  return toIdString(user._id) || null;
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const freelancerUsername = req.nextUrl.searchParams.get("client");

    if (!freelancerUsername) {
      return createResponse({ error: "Client is required" }, 400);
    }

    const booking = await getBookingById(id);

    if (!booking || booking.freelancerUsername !== freelancerUsername) {
      return createResponse({ error: "Booking not found" }, 404);
    }

    if (booking.status === "pending" && isApprovedBookingExpired(booking)) {
      await expireBookingIfNeeded(id);
      const refreshed = (await getBookingById(id)) ?? {
        ...booking,
        status: "expired" as const,
      };
      return createResponse(await toClientFacingBooking(refreshed));
    }

    return createResponse(await toClientFacingBooking(booking));
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json();

    // Dashboard owner update (no freelancerUsername in body)
    if (!("freelancerUsername" in body)) {
      const userId = await getAuthorizedOwnerId();
      if (!userId) {
        return createResponse({ error: "Unauthorized" }, 401);
      }

      const existing = await getBookingById(id);
      if (!existing || existing.freelancerUserId !== userId) {
        return createResponse({ error: "Booking not found" }, 404);
      }

      // Lightweight calendar drag reschedule: update one session's date + time only
      if (
        "client_key" in body &&
        "time_slot" in body &&
        !("sessions" in body)
      ) {
        const rescheduleParsed = rescheduleSessionSchema.safeParse(body);
        if (!rescheduleParsed.success) {
          return createResponse(
            { error: rescheduleParsed.error.format() },
            400
          );
        }

        const { client_key, date, time_slot } = rescheduleParsed.data;
        const sessionIndex = existing.sessions.findIndex(
          (session, index) =>
            (session.client_key ?? String(index)) === client_key
        );
        if (sessionIndex < 0) {
          return createResponse({ error: "Session not found" }, 404);
        }

        const sessions = existing.sessions.map((session, index) => {
          if (index !== sessionIndex) return session;
          return {
            ...session,
            date: normalizeSessionDate(date),
            time_slot,
          };
        });

        const updated = await updateDashboardBooking(id, { sessions });
        if (!updated) {
          return createResponse({ error: "Booking not found" }, 404);
        }

        return createResponse({ booking: serializeBooking(updated) });
      }

      const parsed = dashboardBookingUpdateSchema.safeParse(body);
      if (!parsed.success) {
        return createResponse({ error: parsed.error.format() }, 400);
      }

      const data = parsed.data;
      if (
        data.status &&
        data.status !== existing.status &&
        UNPAID_STATUSES.has(existing.status) &&
        data.status !== "cancelled"
      ) {
        return createResponse(
          {
            error:
              existing.status === "requested"
                ? "Approve or decline this booking request instead."
                : "Unpaid bookings can only be cancelled here. They're confirmed once the payment is received.",
          },
          409
        );
      }
      const packageIds = data.packageIds ?? existing.packageIds;
      const isCalendarImportWithoutPackages =
        isCalendarImport(existing.source) && packageIds.length === 0;
      const needsQuotation =
        !isCalendarImportWithoutPackages &&
        (data.packageIds !== undefined ||
          data.addOns !== undefined ||
          data.sessions !== undefined ||
          data.paymentOption !== undefined ||
          data.totalRm !== undefined ||
          data.pax !== undefined);

      let updatePayload: Parameters<typeof updateDashboardBooking>[1] = {};

      if (data.contact) {
        updatePayload.contact = data.contact;
      }
      if (data.status) {
        updatePayload.status = data.status;
      }
      if (data.remarks !== undefined) {
        updatePayload.remarks = data.remarks;
      }

      const contactForParty = data.contact ?? existing.contact;
      try {
        if (data.pax !== undefined || data.party !== undefined) {
          const bookerInstagram =
            data.instagram !== undefined
              ? resolveOptionalInstagram(data.instagram)
              : getBookingParty(existing)[0]?.clientDetails?.instagram;
          const partyInput =
            data.party ??
            getBookingParty(existing).map((member, index) => ({
              name: index === 0 ? contactForParty.name : member.name,
              ...(member.clientDetails?.instagram
                ? {
                    clientDetails: {
                      instagram: member.clientDetails.instagram,
                    },
                  }
                : {}),
            }));
          const partyResult = resolveManualBookingParty(
            contactForParty.name,
            data.pax ?? getBookingPax(existing),
            partyInput,
            bookerInstagram
          );
          updatePayload.pax = partyResult.pax;
          updatePayload.party = partyResult.party;
          updatePayload.clientDetails = partyResult.clientDetails ?? null;
        } else if (data.instagram !== undefined) {
          const nextDetails = withInstagram(
            existing.clientDetails,
            data.instagram
          );
          updatePayload.clientDetails = nextDetails;
          const party = getBookingParty(existing);
          updatePayload.pax = getBookingPax(existing);
          updatePayload.party = party.map((member, index) =>
            index === 0
              ? {
                  name: contactForParty.name,
                  ...(nextDetails ? { clientDetails: nextDetails } : {}),
                }
              : member
          );
        } else if (data.contact) {
          const party = getBookingParty(existing);
          updatePayload.pax = getBookingPax(existing);
          updatePayload.party = [
            { ...party[0], name: data.contact.name },
            ...party.slice(1),
          ];
        }
      } catch (error) {
        return createResponse(
          {
            error:
              error instanceof Error
                ? error.message
                : "Check the party details.",
          },
          400
        );
      }

      if (isCalendarImportWithoutPackages && data.sessions) {
        const walkInLocation = data.sessions.some((session) => session.walk_in)
          ? (await new SettingModel().findSettingsByUserId(userId))?.travel
              .location
          : undefined;
        updatePayload.sessions = data.sessions.map((session, index) => ({
          status: "scheduled" as const,
          name: session.name,
          packageId: session.packageId || GOOGLE_IMPORT_PACKAGE_ID,
          order: session.order ?? index,
          date: normalizeSessionDate(session.date),
          time_slot: session.time_slot,
          ...(session.ready_by ? { ready_by: session.ready_by } : {}),
          location:
            session.walk_in && walkInLocation
              ? walkInLocation
              : session.location,
          ...(session.walk_in ? { walk_in: true } : {}),
          client_key: session.client_key,
        }));
        if (data.contact?.name) {
          updatePayload.packageNames = data.contact.name;
        }
      }

      if (needsQuotation) {
        const sessions = data.sessions;
        if (!sessions || sessions.length === 0) {
          return createResponse(
            { error: "Sessions are required when updating booking details." },
            400
          );
        }

        const quotationInput: BookingQuotationInput = {
          freelancerUsername: existing.freelancerUsername,
          intent: "booking",
          contact: data.contact ?? existing.contact,
          pax:
            typeof updatePayload.pax === "number"
              ? updatePayload.pax
              : getBookingPax(existing),
          packageIds,
          addOns: data.addOns ?? [],
          sessions,
          paymentOption: data.paymentOption ?? existing.paymentOption,
        };

        const savingCustom = Boolean(data.customEvent);
        const isLegacyBooking =
          !savingCustom &&
          !existing.dayMode &&
          existing.packageIds.length === packageIds.length &&
          existing.packageIds.every((id, index) => id === packageIds[index]);

        const owner = await getSessionUser();
        const { invoice, packageNames, sessions: storedSessions, dayMode, paymentOption } =
          await resolveBookingQuotation(userId, quotationInput, {
            relaxPaymentDeadline: true,
            discountedTotalRm: data.totalRm,
            legacy: isLegacyBooking,
            processingFee: Boolean(existing.invoice.breakdown?.processingFeeRm),
            platformFee: Boolean(existing.invoice.breakdown?.platformFeeRm),
            customEvent: data.customEvent,
            customAddOns: data.customAddOns ?? existing.customAddOns,
            scheduling: getSchedulingMode(owner ?? {}),
          });

        const scheduleWarnings = await assertSessionsAvailable(userId, storedSessions, {
          travelPolicy: "warn",
          excludeBookingId: id,
        });
        updatePayload = {
          ...updatePayload,
          scheduleWarnings,
          packageIds: savingCustom ? [] : packageIds,
          packageNames,
          customEvent: savingCustom ? data.customEvent : null,
          customAddOns: data.customAddOns ?? existing.customAddOns ?? [],
          ...(dayMode ? { dayMode } : {}),
          addOnIds: (data.addOns ?? []).map((addOn) => addOn.id),
          sessions: storedSessions,
          invoice,
          paymentOption,
        };
      }

      const unset: (keyof Booking)[] = [];
      if (isCalendarImport(existing.source) && data.importedPayment) {
        const sessions = updatePayload.sessions ?? existing.sessions;
        const built = buildImportedPayment(
          data.importedPayment,
          importedInvoiceLabel(sessions, data.contact?.name ?? existing.packageNames)
        );
        if (!built.ok) {
          return createResponse({ error: built.error }, 400);
        }
        updatePayload.invoice = built.payment.invoice;
        updatePayload.paymentOption = built.payment.paymentOption;
        if (built.payment.depositPaidAt) {
          updatePayload.depositPaidAt = built.payment.depositPaidAt;
        }
        if (built.payment.balancePaidAt) {
          updatePayload.balancePaidAt = built.payment.balancePaidAt;
        }
        if (built.payment.balancePaidRm != null) {
          updatePayload.balancePaidRm = built.payment.balancePaidRm;
        }
        unset.push(...built.payment.unset);
      }

      if (data.serviceRole) {
        updatePayload.serviceRole = data.serviceRole;
      }
      const serviceTouched =
        data.serviceRole !== undefined ||
        data.packageIds !== undefined ||
        data.sessions !== undefined ||
        data.customEvent !== undefined;
      if (serviceTouched) {
        const owner = await new UserModel().findById(userId);
        if (owner) {
          const customEvent = data.customEvent
            ? true
            : data.packageIds && data.packageIds.length > 0
              ? false
              : Boolean(existing.customEvent);
          const serviceError = await bookingServiceError({
            accountRoles: getUserRoles(owner),
            serviceRole: data.serviceRole ?? existing.serviceRole,
            packageId: customEvent
              ? null
              : (data.packageIds ?? existing.packageIds)[0],
            styleIds: data.sessions?.map((session) => session.style?.id),
            customEvent,
          });
          if (serviceError) {
            return createResponse({ error: serviceError }, 400);
          }
        }
      }

      const updated = await updateDashboardBooking(id, updatePayload, { unset });
      if (!updated) {
        return createResponse({ error: "Booking not found" }, 404);
      }

      return createResponse({ booking: serializeBooking(updated) });
    }

    // Public client status update
    const parsed = updateBookingStatusSchema.safeParse(body);

    if (!parsed.success) {
      return createResponse({ error: parsed.error.format() }, 400);
    }

    const booking = await getBookingById(id);

    if (!booking || booking.freelancerUsername !== parsed.data.freelancerUsername) {
      return createResponse({ error: "Booking not found" }, 404);
    }

    if (booking.status !== "pending") {
      return createResponse({ error: "Booking can no longer be updated" }, 409);
    }

    const updated = await updateBookingStatus(id, parsed.data.status);

    if (!updated) {
      return createResponse({ error: "Booking not found" }, 404);
    }

    return createResponse(await toClientFacingBooking(updated));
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

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const userId = await getAuthorizedOwnerId();
    if (!userId) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const booking = await getBookingById(id);
    if (!booking || booking.freelancerUserId !== userId) {
      return createResponse({ error: "Booking not found" }, 404);
    }

    await deleteBooking(id);
    return createResponse({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
