import { NextRequest } from "next/server";
import Stripe from "stripe";
import { z } from "zod";

import { bookingModel } from "@/models/Booking";
import { SettingModel } from "@/models/Setting";
import { toIdString } from "@/schemas/objectId";
import { paymentSettingSchema } from "@/schemas/settingSchema";
import { createResponse, handleError } from "@/utils/apiHelper";
import {
  applyPaymentOption,
  resolveRequestPaymentOption,
} from "@/utils/booking/pricing";
import { isApprovedBookingExpired } from "@/utils/booking/expiry";
import {
  awaitsClientPayment,
  isDashboardPaymentLink,
} from "@/utils/booking/paymentLink";
import {
  expireBookingIfNeeded,
  getBookingById,
  markBookingPaymentFailed,
} from "@/utils/bookings";
import {
  createBalanceCheckoutSession,
  createDepositCheckoutSession,
} from "@/utils/stripe/checkout";
import { getFreelancerByUsername } from "@/utils/users";

const checkoutRequestSchema = z.object({
  bookingId: z.string().min(1),
  freelancerUsername: z.string().min(1),
  purpose: z.enum(["deposit", "balance"]).default("deposit"),
  /** Approved booking requests / payment-link bookings only: what the client chose to pay now. */
  paymentOption: z.enum(["deposit", "full"]).optional(),
});

export async function POST(req: NextRequest) {
  let pendingBookingIdToFail: string | null = null;

  try {
    const body = await req.json();
    const parsed = checkoutRequestSchema.safeParse(body);

    if (!parsed.success) {
      return createResponse({ error: parsed.error.format() }, 400);
    }

    const { bookingId, freelancerUsername, purpose } = parsed.data;
    const booking = await getBookingById(bookingId);

    if (
      !booking ||
      booking.freelancerUsername !== freelancerUsername.toLowerCase()
    ) {
      return createResponse({ error: "Booking not found" }, 404);
    }

    if (purpose === "deposit") {
      if (isApprovedBookingExpired(booking)) {
        await expireBookingIfNeeded(bookingId);
        return createResponse(
          { error: "This booking has expired. Please create a new booking." },
          409
        );
      }
      if (booking.status !== "pending") {
        return createResponse({ error: "Booking can no longer be paid." }, 409);
      }
      pendingBookingIdToFail = bookingId;
    } else {
      if (booking.status !== "confirmed") {
        return createResponse(
          { error: "Balance can only be paid on a confirmed booking." },
          409
        );
      }
      if (booking.paymentOption !== "deposit" || booking.invoice.balanceRm <= 0) {
        return createResponse(
          { error: "This booking has no remaining balance." },
          409
        );
      }
    }

    const freelancer = await getFreelancerByUsername(freelancerUsername);
    if (!freelancer?.stripe_account_id) {
      return createResponse(
        { error: "This stylist cannot accept payments yet." },
        503
      );
    }

    const freelancerId = toIdString(freelancer._id as never);
    const settings = freelancerId
      ? await new SettingModel().findSettingsByUserId(freelancerId)
      : null;
    const paymentMethod = paymentSettingSchema.parse(
      settings?.payment ?? {}
    ).method;

    if (paymentMethod !== "payment_gateway") {
      return createResponse(
        {
          error:
            "This stylist accepts manual bank transfer. Refresh and try again.",
        },
        409
      );
    }

    // Approved requests keep the deposit invoice until paid; the client can still choose full.
    // Dashboard payment links charge the deposit or full amount the stylist already chose.
    const requestOption = awaitsClientPayment(booking)
      ? isDashboardPaymentLink(booking)
        ? booking.paymentOption
        : resolveRequestPaymentOption(
            booking.invoice,
            booking.sessions,
            paymentSettingSchema.parse(settings?.payment ?? {}).balance_due_before,
            parsed.data.paymentOption ?? booking.paymentOption
          )
      : null;
    const chargeBooking =
      requestOption === "full"
        ? {
            ...booking,
            paymentOption: "full" as const,
            invoice: applyPaymentOption(booking.invoice, "full"),
          }
        : booking;

    const session =
      purpose === "balance"
        ? await createBalanceCheckoutSession({
            booking,
            freelancerUsername: freelancerUsername.toLowerCase(),
            stripeAccountId: freelancer.stripe_account_id,
          })
        : await createDepositCheckoutSession({
            booking: chargeBooking,
            freelancerUsername: freelancerUsername.toLowerCase(),
            stripeAccountId: freelancer.stripe_account_id,
          });

    pendingBookingIdToFail = null;

    await bookingModel.update(
      bookingId,
      {
        stripeCheckoutSessionId: session.id,
        paymentChannel: "payment_gateway",
      },
      z.object({
        stripeCheckoutSessionId: z.string(),
        paymentChannel: z.literal("payment_gateway"),
      })
    );

    return createResponse({ url: session.url }, 200);
  } catch (error) {
    if (pendingBookingIdToFail) {
      try {
        await markBookingPaymentFailed(pendingBookingIdToFail);
      } catch (cleanupError) {
        console.error(
          "Failed to roll back unpaid booking after checkout error:",
          cleanupError
        );
      }
    }

    if (error instanceof Stripe.errors.StripeError) {
      return createResponse(
        { error: error.message || "Stripe request failed." },
        error.statusCode ?? 400
      );
    }

    if (error instanceof Error) {
      return createResponse({ error: error.message }, 400);
    }

    return handleError(error);
  }
}
