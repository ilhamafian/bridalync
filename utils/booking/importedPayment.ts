import type { Booking, ImportedPaymentInput } from "@/schemas/bookingSchema";
import { BOOKING_TIMEZONE, toDateKey } from "@/utils/booking/availability";
import { roundRm } from "@/utils/booking/pricing";

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

export type { ImportedPaymentInput };
export type ImportedPaymentStatus = ImportedPaymentInput["status"];

export type ImportedPaymentForm = {
  status: ImportedPaymentStatus;
  totalRm: string;
  paidRm: string;
  paidAt: string;
  balancePaid: boolean;
  balancePaidAt: string;
};

export type ImportedPaymentUnsetField =
  | "depositPaidAt"
  | "balancePaidAt"
  | "balancePaidRm";

export type BuiltImportedPayment = {
  invoice: Booking["invoice"];
  paymentOption: Booking["paymentOption"];
  depositPaidAt?: Date;
  balancePaidAt?: Date;
  balancePaidRm?: number;
  unset: ImportedPaymentUnsetField[];
};

export function emptyImportedPaymentForm(): ImportedPaymentForm {
  return {
    status: "unpaid",
    totalRm: "",
    paidRm: "",
    paidAt: "",
    balancePaid: false,
    balancePaidAt: "",
  };
}

/** Whole ringgit from a form field. Blank or invalid returns null. */
export function parseImportedRm(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const amount = Number(trimmed);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return roundRm(amount);
}

export function hasRecordedImportedPayment(booking: {
  invoice: { totalRm: number };
}) {
  return booking.invoice.totalRm > 0;
}

export function formatImportedPaymentDate(value: string | Date | undefined) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-MY", {
    timeZone: BOOKING_TIMEZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Restore the edit form from a booking that may never have had a payment recorded. */
export function importedPaymentFromBooking(booking: {
  invoice: { totalRm: number; depositRm: number };
  paymentOption: "deposit" | "full";
  depositPaidAt?: string;
  balancePaidAt?: string;
  balancePaidRm?: number;
}): ImportedPaymentForm {
  const empty = emptyImportedPaymentForm();
  const total = roundRm(booking.invoice.totalRm);
  if (total <= 0) return empty;

  const balancePaidRm = roundRm(booking.balancePaidRm ?? 0);
  if (balancePaidRm > 0) {
    return {
      status: "deposit",
      totalRm: String(total),
      paidRm: String(Math.max(0, total - balancePaidRm)),
      paidAt: booking.depositPaidAt ? toDateKey(booking.depositPaidAt) : "",
      balancePaid: true,
      balancePaidAt: booking.balancePaidAt ? toDateKey(booking.balancePaidAt) : "",
    };
  }

  if (booking.paymentOption === "deposit" && booking.invoice.depositRm > 0) {
    return {
      ...empty,
      status: "deposit",
      totalRm: String(total),
      paidRm: String(roundRm(booking.invoice.depositRm)),
      paidAt: booking.depositPaidAt ? toDateKey(booking.depositPaidAt) : "",
    };
  }

  if (booking.depositPaidAt || booking.paymentOption === "full") {
    return {
      ...empty,
      status: "full",
      totalRm: String(total),
      paidAt: booking.depositPaidAt ? toDateKey(booking.depositPaidAt) : "",
    };
  }

  return { ...empty, totalRm: String(total) };
}

/**
 * Form values for the save payload.
 * Unpaid with a blank total omits the payment when nothing was recorded yet,
 * and clears it when a total was saved before.
 */
export function importedPaymentFromForm(
  form: ImportedPaymentForm,
  recorded: boolean
): { error: string } | { payment?: ImportedPaymentInput } {
  if (form.status === "unpaid" && !form.totalRm.trim()) {
    return recorded ? { payment: { status: "unpaid", totalRm: 0 } } : {};
  }

  const total = readAmount(form.totalRm, form.status === "full" ? "amount" : "total");
  if ("error" in total) return total;

  if (form.status === "unpaid") {
    return { payment: { status: "unpaid", totalRm: total.amount } };
  }

  if (total.amount <= 0) {
    return { error: "Enter an amount greater than RM 0." };
  }

  const paidAt = form.paidAt.trim();
  if (!paidAt) return { error: "Enter the payment date." };

  if (form.status === "full") {
    return {
      payment: { status: "full", totalRm: total.amount, paidAt },
    };
  }

  const paid = readAmount(form.paidRm, "amount paid");
  if ("error" in paid) return paid;
  if (paid.amount <= 0) return { error: "Enter the amount paid." };
  if (paid.amount >= total.amount) {
    return {
      error: "That amount pays the booking in full. Choose Paid in full.",
    };
  }

  if (!form.balancePaid) {
    return {
      payment: {
        status: "deposit",
        totalRm: total.amount,
        paidRm: paid.amount,
        paidAt,
      },
    };
  }

  const balancePaidAt = form.balancePaidAt.trim();
  if (!balancePaidAt) return { error: "Enter the date the balance was paid." };

  return {
    payment: {
      status: "deposit",
      totalRm: total.amount,
      paidRm: paid.amount,
      paidAt,
      balancePaid: true,
      balancePaidAt,
    },
  };
}

export function importedInvoiceLabel(
  sessions: { name?: string }[],
  fallback?: string
) {
  const names = sessions
    .map((session) => session.name?.trim())
    .filter((name): name is string => Boolean(name));
  if (names.length > 0) return names.join(", ");
  const name = fallback?.trim();
  return name || "Booking";
}

/**
 * Invoice + payment timestamps for an imported booking.
 * A settled deposit matches a normal balance payment: the invoice is paid in full
 * and `balancePaidRm` keeps the second amount so Payments lists both.
 */
export function buildImportedPayment(
  input: ImportedPaymentInput,
  label: string,
  now = new Date()
): { ok: true; payment: BuiltImportedPayment } | { ok: false; error: string } {
  const totalRm = roundRm(input.totalRm);
  const lineLabel = label.trim() || "Booking";
  const today = toDateKey(now);

  if (input.status === "unpaid") {
    return {
      ok: true,
      payment: {
        invoice: invoiceFor(lineLabel, totalRm, 0, totalRm),
        paymentOption: totalRm > 0 ? "deposit" : "full",
        unset: ["depositPaidAt", "balancePaidAt", "balancePaidRm"],
      },
    };
  }

  if (totalRm <= 0) {
    return { ok: false, error: "Enter an amount greater than RM 0." };
  }

  const paidAt = readPaymentDate(input.paidAt, today, "payment date");
  if ("error" in paidAt) return { ok: false, error: paidAt.error };

  if (input.status === "full") {
    return {
      ok: true,
      payment: {
        invoice: invoiceFor(lineLabel, totalRm, totalRm, 0),
        paymentOption: "full",
        depositPaidAt: paidAt.date,
        unset: ["balancePaidAt", "balancePaidRm"],
      },
    };
  }

  const paidRm = roundRm(input.paidRm ?? 0);
  if (paidRm <= 0) return { ok: false, error: "Enter the amount paid." };
  if (paidRm >= totalRm) {
    return {
      ok: false,
      error: "That amount pays the booking in full. Choose Paid in full.",
    };
  }

  if (!input.balancePaid) {
    return {
      ok: true,
      payment: {
        invoice: invoiceFor(lineLabel, totalRm, paidRm, totalRm - paidRm),
        paymentOption: "deposit",
        depositPaidAt: paidAt.date,
        unset: ["balancePaidAt", "balancePaidRm"],
      },
    };
  }

  const balancePaidAt = readPaymentDate(
    input.balancePaidAt,
    today,
    "balance payment date"
  );
  if ("error" in balancePaidAt) return { ok: false, error: balancePaidAt.error };

  return {
    ok: true,
    payment: {
      invoice: invoiceFor(lineLabel, totalRm, totalRm, 0),
      paymentOption: "full",
      depositPaidAt: paidAt.date,
      balancePaidAt: balancePaidAt.date,
      balancePaidRm: totalRm - paidRm,
      unset: [],
    },
  };
}

function invoiceFor(
  label: string,
  totalRm: number,
  depositRm: number,
  balanceRm: number
): Booking["invoice"] {
  return {
    lineItems: [{ label, amountRm: totalRm }],
    totalRm,
    depositRm,
    balanceRm,
    breakdown: {
      sessions: [{ label, amountRm: totalRm }],
      addOns: [],
      travelFeeRm: 0,
    },
  };
}

function readAmount(
  raw: string,
  label: string
): { error: string } | { amount: number } {
  if (!raw.trim()) return { error: `Enter the ${label}.` };
  const amount = parseImportedRm(raw);
  if (amount == null) return { error: `Enter a valid ${label}.` };
  return { amount };
}

/**
 * Noon in Malaysia for a `YYYY-MM-DD` the stylist picked.
 * Rejects a missing, invalid, or future day.
 */
export function parseOutsidePaymentDate(
  value: string | undefined,
  now = new Date(),
  label = "payment date"
) {
  return readPaymentDate(value, toDateKey(now), label);
}

/** Noon in Malaysia so the calendar day stays the day the stylist picked. */
function readPaymentDate(
  value: string | undefined,
  today: string,
  label: string
): { error: string } | { date: Date } {
  const dateKey = value?.trim() ?? "";
  if (!DATE_KEY.test(dateKey)) {
    return { error: `Enter the ${label}.` };
  }
  const date = new Date(`${dateKey}T12:00:00+08:00`);
  if (Number.isNaN(date.getTime()) || toDateKey(date) !== dateKey) {
    return { error: `Enter a valid ${label}.` };
  }
  if (dateKey > today) {
    return { error: `The ${label} can't be in the future.` };
  }
  return { date };
}
