import type Stripe from "stripe";

import { getStripe } from "@/lib/stripe";
import { getAppUrl } from "@/utils/appUrl";
import type { PersistedBooking } from "@/schemas/bookingSchema";
import { getApprovedBookingExpiryDate } from "@/utils/booking/expiry";
import { awaitsClientPayment } from "@/utils/booking/paymentLink";
import { getPlatformFeeForCharge } from "@/utils/booking/pricing";
import {
  ensurePaymentCapabilities,
  isAccountReadyForClientCharges,
} from "@/utils/stripe/connect";
import { buildBookingCheckoutMetadata } from "@/utils/stripe/metadata";

/** Stripe allows 30 minutes–24 hours; keep abandoned slots free sooner. */
const CHECKOUT_SESSION_TTL_SECONDS = 30 * 60;

function toStripeAmount(rm: number) {
  return Math.round(rm * 100);
}

function applicationFeeParams(
  booking: PersistedBooking,
  purpose: "deposit" | "balance" | "full",
  chargeRm: number
): Pick<Stripe.Checkout.SessionCreateParams.PaymentIntentData, "application_fee_amount"> {
  const feeRm = getPlatformFeeForCharge(booking.invoice, purpose, chargeRm);
  return feeRm > 0 ? { application_fee_amount: toStripeAmount(feeRm) } : {};
}

function checkoutExpiresAt() {
  return Math.floor(Date.now() / 1000) + CHECKOUT_SESSION_TTL_SECONDS;
}

function isFpxAvailable(account: Awaited<ReturnType<typeof ensurePaymentCapabilities>>) {
  const status = account.capabilities?.fpx_payments;
  return status === "active" || status === "pending";
}

function checkoutPaymentMethodTypes(
  account: Awaited<ReturnType<typeof ensurePaymentCapabilities>>
): Stripe.Checkout.SessionCreateParams.PaymentMethodType[] {
  return isFpxAvailable(account) ? ["card", "fpx"] : ["card"];
}

async function prepareConnectedAccountForCheckout(stripeAccountId: string) {
  const account = await ensurePaymentCapabilities(stripeAccountId);
  if (!isAccountReadyForClientCharges(account)) {
    throw new Error("This stylist cannot accept payments yet.");
  }
  return account;
}

async function createConnectedCheckoutSession(
  params: Stripe.Checkout.SessionCreateParams,
  stripeAccountId: string,
  account: Awaited<ReturnType<typeof ensurePaymentCapabilities>>
) {
  const stripe = getStripe();
  const paymentMethodTypes = checkoutPaymentMethodTypes(account);

  const sessionParams: Stripe.Checkout.SessionCreateParams = {
    ...params,
    expires_at: params.expires_at ?? checkoutExpiresAt(),
    // Deferred Standard accounts have no Dashboard payment-method settings,
    // so dynamic methods resolve to none. Cards and FPX are valid for MYR.
    payment_method_types: paymentMethodTypes,
  };

  try {
    return await stripe.checkout.sessions.create(sessionParams, {
      stripeAccount: stripeAccountId,
    });
  } catch (error) {
    if (paymentMethodTypes.includes("fpx")) {
      return stripe.checkout.sessions.create(
        {
          ...sessionParams,
          payment_method_types: ["card"],
        },
        { stripeAccount: stripeAccountId }
      );
    }
    throw error;
  }
}

export async function createDepositCheckoutSession(input: {
  booking: PersistedBooking;
  freelancerUsername: string;
  stripeAccountId: string;
}) {
  const appUrl = getAppUrl();
  const bookingId = String(input.booking._id);
  const amountDueRm = input.booking.invoice.depositRm;
  const isFullPayment =
    input.booking.paymentOption === "full" ||
    input.booking.invoice.balanceRm === 0;

  if (amountDueRm <= 0) {
    throw new Error("This booking does not require a payment.");
  }

  const chargeRm = amountDueRm;

  const account = await prepareConnectedAccountForCheckout(input.stripeAccountId);

  const metadata = buildBookingCheckoutMetadata({
    booking: input.booking,
    freelancerUsername: input.freelancerUsername,
  });

  const productName = isFullPayment
    ? `Full payment — ${input.booking.packageNames}`
    : `Deposit — ${input.booking.packageNames}`;
  const productDescription = isFullPayment
    ? `Full booking payment with ${input.freelancerUsername} on Bridalync`
    : `Booking deposit with ${input.freelancerUsername} on Bridalync`;
  const paymentDescription = isFullPayment
    ? `Bridalync full payment — ${input.booking.packageNames} (${input.freelancerUsername})`
    : `Bridalync deposit — ${input.booking.packageNames} (${input.freelancerUsername})`;

  const expiryDate = getApprovedBookingExpiryDate(input.booking);
  const nowSec = Math.floor(Date.now() / 1000);
  const minStripeExpirySec = nowSec + 31 * 60;
  const maxStripeExpirySec = nowSec + 23 * 60 * 60 + 55 * 60;
  const expirySec = expiryDate ? Math.floor(expiryDate.getTime() / 1000) : null;
  const stripeExpiresAt =
    expirySec !== null && expirySec >= minStripeExpirySec
      ? Math.min(expirySec, maxStripeExpirySec)
      : undefined;

  const session = await createConnectedCheckoutSession(
    {
      mode: "payment",
      ...(stripeExpiresAt ? { expires_at: stripeExpiresAt } : {}),
      customer_email: input.booking.contact.email,
      line_items: [
        {
          price_data: {
            currency: "myr",
            unit_amount: toStripeAmount(chargeRm),
            product_data: {
              name: productName,
              description: productDescription,
              metadata: {
                bookingId: metadata.bookingId,
                packageName: metadata.packageNames,
              },
            },
          },
          quantity: 1,
        },
      ],
      metadata,
      payment_intent_data: {
        metadata,
        description: paymentDescription,
        ...applicationFeeParams(
          input.booking,
          isFullPayment ? "full" : "deposit",
          chargeRm
        ),
      },
      success_url: `${appUrl}/${input.freelancerUsername}/bookings/${bookingId}?payment=success`,
      cancel_url: awaitsClientPayment(input.booking)
        ? `${appUrl}/${input.freelancerUsername}/bookings/${bookingId}?payment=cancelled`
        : `${appUrl}/${input.freelancerUsername}?payment=cancelled`,
    },
    input.stripeAccountId,
    account
  );

  if (!session.url) {
    throw new Error("Could not create Stripe Checkout session.");
  }

  return session;
}

export async function createBalanceCheckoutSession(input: {
  booking: PersistedBooking;
  freelancerUsername: string;
  stripeAccountId: string;
}) {
  const appUrl = getAppUrl();
  const bookingId = String(input.booking._id);
  const amountDueRm = input.booking.invoice.balanceRm;

  if (amountDueRm <= 0) {
    throw new Error("This booking has no remaining balance.");
  }

  const chargeRm = amountDueRm;

  const account = await prepareConnectedAccountForCheckout(input.stripeAccountId);

  const metadata = buildBookingCheckoutMetadata({
    booking: input.booking,
    freelancerUsername: input.freelancerUsername,
    purpose: "balance",
  });

  const productName = `Balance — ${input.booking.packageNames}`;
  const productDescription = `Remaining booking balance with ${input.freelancerUsername} on Bridalync`;
  const paymentDescription = `Bridalync balance — ${input.booking.packageNames} (${input.freelancerUsername})`;

  const session = await createConnectedCheckoutSession(
    {
      mode: "payment",
      customer_email: input.booking.contact.email,
      line_items: [
        {
          price_data: {
            currency: "myr",
            unit_amount: toStripeAmount(chargeRm),
            product_data: {
              name: productName,
              description: productDescription,
              metadata: {
                bookingId: metadata.bookingId,
                packageName: metadata.packageNames,
              },
            },
          },
          quantity: 1,
        },
      ],
      metadata,
      payment_intent_data: {
        metadata,
        description: paymentDescription,
        ...applicationFeeParams(input.booking, "balance", chargeRm),
      },
      success_url: `${appUrl}/${input.freelancerUsername}/bookings/${bookingId}?payment=balance-success`,
      cancel_url: `${appUrl}/${input.freelancerUsername}/bookings/${bookingId}?payment=cancelled`,
    },
    input.stripeAccountId,
    account
  );

  if (!session.url) {
    throw new Error("Could not create Stripe Checkout session.");
  }

  return session;
}
