import { z } from "zod";

import { addressSchema } from "@/schemas/addressSchema";
import { clientInfoSettingSchema } from "@/schemas/clientInfoSchema";

const hhmm = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const MALAYSIA_REGION_IDS = [
  "klang_valley",
  "negeri_sembilan",
  "melaka",
  "johor",
  "perak",
  "pahang",
  "kedah",
  "penang",
  "perlis",
  "kelantan",
  "terengganu",
  "sabah",
  "sarawak",
  "labuan",
] as const;

export const regionIdSchema = z.enum(MALAYSIA_REGION_IDS);

/** Price per region; a missing region isn't served. */
export const regionPricesSchema = z.partialRecord(
  regionIdSchema,
  z.number().min(0)
);

export const travelModeSchema = z.enum(["distance", "region", "hybrid"]);
export const travelRegionModeSchema = z.enum(["fixed", "per_event"]);
export const accommodationProviderSchema = z.enum(["self", "client"]);

/** Extra per-km rates beyond the standard rate. */
export const MAX_DISTANCE_RATES = 8;

export const distanceRateSchema = z.object({
  /** One-way kilometres. The rate replaces the standard rate past this distance. */
  over_km: z.number().int().min(1).max(100_000),
  /** RM per km, including 0. Applies to the whole round trip. */
  rate_per_km: z.number().min(0),
});

export const distanceRatesSchema = z
  .array(distanceRateSchema)
  .max(MAX_DISTANCE_RATES)
  .refine(
    (rates) => new Set(rates.map((rate) => rate.over_km)).size === rates.length,
    { message: "Each distance can only have one rate." }
  );

export const travelSettingSchema = z.object({
  enabled: z.boolean(),
  /** Missing = distance. */
  mode: travelModeSchema.optional(),
  /** RM per km for the whole round trip, including 0. */
  rate_per_km: z.number().min(0),
  /**
   * Extra rates that replace `rate_per_km` for the whole trip once the one-way
   * distance is over `over_km`. The furthest matching distance wins. Missing
   * falls back to the single `long_distance_rate_per_km` field.
   */
  distance_rates: distanceRatesSchema.optional(),
  /**
   * Single extra rate, kept in sync when `distance_rates` has one entry.
   * Replaces `rate_per_km` for the whole trip once the one-way distance is
   * over `long_distance_threshold_km`. Unset = same rate.
   */
  long_distance_rate_per_km: z.number().min(0).optional(),
  /**
   * One-way kilometres after which `long_distance_rate_per_km` applies.
   * Missing = 100 (`LONG_DISTANCE_THRESHOLD_KM`).
   */
  long_distance_threshold_km: z.number().int().min(1).max(100_000).optional(),
  /** Base for distance and hybrid; By state keeps whatever is stored. */
  location: addressSchema,
  /**
   * By state and Hybrid save `per_event` and switch `charge_by` to event.
   * By state: each event's price per state replaces the event price. Hybrid:
   * the event price plus the per-km rate inside the base state, and each
   * event's state price outside it. `fixed` remains only on accounts saved
   * before that switch. Missing = fixed.
   */
  region_mode: travelRegionModeSchema.optional(),
  region_prices: regionPricesSchema.optional(),
  /** Who provides accommodation and transport for venues outside `base_region`. Missing = self. */
  accommodation_by: accommodationProviderSchema.optional(),
  /** The stylist's home state; required when `accommodation_by` is "client". */
  base_region: regionIdSchema.optional(),
  /** States where a slot-holding booking blocks the day before and after each session for clients. Missing = none. */
  travel_buffer_regions: z.array(regionIdSchema).optional(),
  /** States clients can't book venues in (never `base_region`). Missing = every state served. */
  unserved_regions: z.array(regionIdSchema).optional(),
  /**
   * Whether clients see the distance travel fee as its own line on the booking
   * quotation and invoice. Missing = hidden, folded into the session or event
   * price. State prices are never listed as a travel fee.
   */
  show_fee: z.boolean().optional(),
});

export const paymentMethodSchema = z.enum([
  "manual_transfer",
  "payment_gateway",
]);

export const paymentSettingSchema = z.object({
  balance_due_before: z.number().default(3),
  method: paymentMethodSchema.default("manual_transfer"),
  qr_image_url: z.string().optional(),
  payee_name: z.string().optional(),
  bank_name: z.string().optional(),
  account_number: z.string().optional(),
});

export function hasManualTransferDetails(
  payment: Pick<
    z.infer<typeof paymentSettingSchema>,
    "qr_image_url" | "payee_name" | "bank_name" | "account_number"
  >
): boolean {
  return Boolean(
    payment.qr_image_url?.trim() &&
      payment.payee_name?.trim() &&
      payment.bank_name?.trim() &&
      payment.account_number?.trim()
  );
}

export type ManualTransferDetails = {
  qrImageUrl: string;
  payeeName: string;
  bankName: string;
  accountNumber: string;
};

export function toManualTransferDetails(
  payment: Pick<
    z.infer<typeof paymentSettingSchema>,
    "qr_image_url" | "payee_name" | "bank_name" | "account_number"
  >
): ManualTransferDetails | null {
  if (!hasManualTransferDetails(payment)) return null;
  return {
    qrImageUrl: payment.qr_image_url!.trim(),
    payeeName: payment.payee_name!.trim(),
    bankName: payment.bank_name!.trim(),
    accountNumber: payment.account_number!.trim(),
  };
}

export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

export const DEFAULT_TERMS_AND_CONDITIONS = `Booking deposit:
A non-refundable booking deposit is required to secure slot.

Balance payment:
The remaining amount must be fully settled no later than 3 days before the event date.

Booking cancellation:
If the client(s) cancels after paying the booking deposit, the deposit is non-refundable and will be forfeited.

If full payment has been made and the client(s) cancels, no refund will be issued. However client(s) are allowed to change the slot to any date available.

Date change policy:
Client(s) are allowed to change the event date, however any changes is subject to availability and must be discussed with stylist.`;

export const invoiceSettingSchema = z.object({
  terms_and_conditions: z.string().default(DEFAULT_TERMS_AND_CONDITIONS),
  company_name: z.string().default("Test Company"),
  company_registration_number: z.string().default("1234567890").optional(),
  company_logo: z.string().optional(),
});

export const messageSettingSchema = z.object({
  /** WhatsApp "Leave Review" template; blank/unset = `DEFAULT_REVIEW_REQUEST_TEMPLATE`. */
  review_request: z.string().max(1000).optional(),
  /** WhatsApp message when sending a payment link; blank/unset = `DEFAULT_PAYMENT_LINK_TEMPLATE`. */
  payment_link: z.string().max(1000).optional(),
});

export const timeOfDaySchema = z.string().regex(hhmm, "Expected HH:mm");

/** Clock range that may cross midnight. Settings slots still use `timeSlotSchema`. */
export const clockRangeSchema = z.object({
  startTime: z.string().regex(hhmm, "Expected HH:mm"),
  endTime: z.string().regex(hhmm, "Expected HH:mm"),
});

export const timeSlotSchema = clockRangeSchema.refine(
  ({ startTime, endTime }) => startTime < endTime,
  {
    message: "End time must be after start time",
    path: ["endTime"],
  }
);

/** Service length in minutes. Separate from the travel buffer. */
export const DURATION_MINUTES_MIN = 15;
export const DURATION_MINUTES_MAX = 12 * 60;
export const durationMinutesSchema = z
  .number()
  .int()
  .min(DURATION_MINUTES_MIN)
  .max(DURATION_MINUTES_MAX);

export const SCHEDULE_INTERVALS = [5, 10, 15, 30, 60] as const;
export const scheduleIntervalSchema = z.union([
  z.literal(5),
  z.literal(10),
  z.literal(15),
  z.literal(30),
  z.literal(60),
]);
export const DEFAULT_SCHEDULE_INTERVAL = 30;
export const DEFAULT_TRAVEL_BUFFER_MINUTES = 30;
export const DEFAULT_DURATION_MINUTES = 120;

export const scheduleSettingSchema = z
  .object({
    start: timeOfDaySchema,
    end: timeOfDaySchema,
    interval_minutes: scheduleIntervalSchema,
    /** Added to the drive between two locations. Missing on old settings = 30 when derived. */
    travel_buffer_minutes: z.number().int().min(0).max(24 * 60),
    /** Default session length for non-bride-assistant roles. Missing = usual slot length / 120 min. */
    session_duration_minutes: durationMinutesSchema.optional(),
  })
  .refine(({ start, end }) => start < end, {
    message: "End time must be after start time",
    path: ["end"],
  });

export type ScheduleSetting = z.infer<typeof scheduleSettingSchema>;
export type ScheduleInterval = z.infer<typeof scheduleIntervalSchema>;

export const MUA_TIME_SLOTS = [
  { startTime: "06:00", endTime: "08:00" },
  { startTime: "10:00", endTime: "12:00" },
  { startTime: "14:00", endTime: "16:00" },
  { startTime: "18:00", endTime: "20:00" },
] as const;
export const HS_TIME_SLOTS = [
  { startTime: "07:00", endTime: "08:00" },
  { startTime: "09:00", endTime: "10:00" },
  { startTime: "11:00", endTime: "12:00" },
  { startTime: "17:00", endTime: "18:00" },
  { startTime: "19:00", endTime: "20:00" },
] as const;
export const timeSlotSettingSchema = z
  .array(timeSlotSchema)
  .default(() => MUA_TIME_SLOTS.map((slot) => ({ ...slot })));

export type TimeSlot = z.infer<typeof timeSlotSchema>;
export type TimeSlotSetting = z.infer<typeof timeSlotSettingSchema>;

/** Extra charge for sessions whose slot starts before `before`. */
export const morningCallSettingSchema = z.object({
  enabled: z.boolean(),
  before: timeOfDaySchema,
  price: z.number().min(0),
  /**
   * Whether clients see Morning call as its own priced line on the booking
   * quotation and invoice. Missing = shown.
   */
  show_price: z.boolean().optional(),
});

export type MorningCallSetting = z.infer<typeof morningCallSettingSchema>;

/** App opened by the dashboard Navigate button. Missing = Waze. */
export const navigationAppSchema = z.enum(["waze", "google_maps"]);
export type NavigationApp = z.infer<typeof navigationAppSchema>;
export const DEFAULT_NAVIGATION_APP: NavigationApp = "waze";

export function getDefaultTimeSlots(
  chargeBy: "package" | "style"
): TimeSlot[] {
  const slots = chargeBy === "style" ? HS_TIME_SLOTS : MUA_TIME_SLOTS;
  return slots.map((slot) => ({ ...slot }));
}

const bookingUntilSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");

export const settingSchema = z.object({
  user_id: z.string(),
  charge_by: z.enum(["package", "style"]),
  travel: travelSettingSchema,
  payment: paymentSettingSchema.default(() => paymentSettingSchema.parse({})),
  invoice: invoiceSettingSchema.default(() => invoiceSettingSchema.parse({})),
  time_slots: timeSlotSettingSchema,
  /**
   * Working hours and start-time interval. Missing = derived from `time_slots`
   * (earliest start through latest end) and not written until the stylist saves.
   */
  schedule: scheduleSettingSchema.optional(),
  /** Missing = off. */
  morning_call: morningCallSettingSchema.optional(),
  messages: messageSettingSchema.optional(),
  /** Whether clients see add-on prices when picking add-ons. Missing = shown. */
  show_add_on_prices: z.boolean().optional(),
  /** Extra details clients fill in on the booking wizard's final details step. */
  client_info: clientInfoSettingSchema.optional(),
  /** Clients send a request the stylist approves before paying. Missing = off (pay straight away). */
  booking_requests: z.boolean().optional(),
  /**
   * WhatsApp chat while booking, and on the booking page before payment.
   * Missing = shown. Off hides both until a payment is submitted.
   */
  show_whatsapp_button: z.boolean().optional(),
  /** Dashboard Navigate opens this app. Missing = Waze. */
  navigation_app: navigationAppSchema.optional(),
  /** Legacy: highest calendar year clients may book. Superseded by `booking_until`. */
  max_booking_year: z.number().int().optional(),
  /** Last date (YYYY-MM-DD, inclusive) clients may book. Unset = 31 Dec of `max_booking_year`. */
  booking_until: bookingUntilSchema.optional(),
  created_at: z.coerce.date().optional(),
  updated_at: z.coerce.date().optional(),
});

/** Partial updates must not apply parent `.default()` values (e.g. invoice on payment-only saves). */
export const settingUpdateSchema = z.object({
  charge_by: settingSchema.shape.charge_by.optional(),
  travel: travelSettingSchema
    .partial()
    .extend({
      /** `null` clears it. */
      long_distance_rate_per_km: z.number().min(0).nullable().optional(),
    })
    .optional(),
  payment: paymentSettingSchema.partial().optional(),
  invoice: invoiceSettingSchema.partial().optional(),
  time_slots: z.array(timeSlotSchema).optional(),
  schedule: scheduleSettingSchema.optional(),
  morning_call: morningCallSettingSchema.optional(),
  messages: messageSettingSchema.partial().optional(),
  show_add_on_prices: z.boolean().optional(),
  client_info: clientInfoSettingSchema.optional(),
  booking_requests: z.boolean().optional(),
  show_whatsapp_button: z.boolean().optional(),
  navigation_app: navigationAppSchema.optional(),
  max_booking_year: z.number().int().optional(),
  booking_until: bookingUntilSchema.optional(),
});

export const publicSettingSchema = settingSchema.extend({
  // Client-safe: avoid importing MongoDB ObjectId schema into browser bundle.
  // API routes may still return ObjectId; accept unknown here and normalize at boundaries.
  _id: z.unknown().optional(),
});

export type Setting = z.infer<typeof settingSchema>;
export type SettingUpdate = z.infer<typeof settingUpdateSchema>;
export type PublicSetting = z.infer<typeof publicSettingSchema>;
export type TravelSetting = z.infer<typeof travelSettingSchema>;
export type TravelMode = z.infer<typeof travelModeSchema>;
export type TravelRegionMode = z.infer<typeof travelRegionModeSchema>;
export type AccommodationProvider = z.infer<typeof accommodationProviderSchema>;
export type RegionId = z.infer<typeof regionIdSchema>;
export type RegionPrices = z.infer<typeof regionPricesSchema>;
export type PaymentSetting = z.infer<typeof paymentSettingSchema>;
export type InvoiceSetting = z.infer<typeof invoiceSettingSchema>;
export type MessageSetting = z.infer<typeof messageSettingSchema>;
