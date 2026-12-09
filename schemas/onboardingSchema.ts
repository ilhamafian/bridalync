import { z } from "zod";

import { userRoleSchema, userRolesSchema } from "./roleSchema";
import { travelSettingSchema } from "./settingSchema";

export const onboardingProgressSchema = z.object({
  initial_onboarding: z.boolean().default(false),
  congfigureTravelSettings: z.boolean().default(false),
  createdFirstPackage: z.boolean().default(false),
  configuredInvoice: z.boolean().default(false),
  configureBankAccount: z.boolean().default(false),
  /** Optional so a partial update does not reset it. Missing = not done. */
  configuredEvents: z.boolean().optional(),
  /** Styles or looks, depending on role. Missing = not done. */
  configuredStyles: z.boolean().optional(),
  configuredUsername: z.boolean().default(false),
});

export type OnboardingProgress = z.infer<typeof onboardingProgressSchema>;

export const defaultOnboardingProgress = (): OnboardingProgress =>
  onboardingProgressSchema.parse({});

export function isInitialOnboardingComplete(
  onboarding: OnboardingProgress | undefined
): boolean {
  return onboarding?.initial_onboarding === true;
}

export function isOnboardingComplete(
  onboarding: OnboardingProgress | undefined
): boolean {
  if (!onboarding) return false;

  return (
    onboarding.initial_onboarding &&
    onboarding.congfigureTravelSettings &&
    onboarding.createdFirstPackage &&
    onboarding.configuredInvoice &&
    onboarding.configureBankAccount &&
    onboarding.configuredUsername
  );
}

export const ONBOARDING_STEP_ORDER = [
  "role",
  "travel",
  "invoice",
  "payment",
  "events",
  "styles",
  "username",
  "preview_profile",
] as const;

export type OnboardingStepId = (typeof ONBOARDING_STEP_ORDER)[number];

export function getOnboardingResumeStep(
  onboarding: OnboardingProgress | undefined
): OnboardingStepId {
  if (!onboarding?.congfigureTravelSettings) return "role";
  if (!onboarding.configuredInvoice) return "invoice";
  if (!onboarding.configureBankAccount) return "payment";
  if (!onboarding.configuredEvents) return "events";
  if (!onboarding.configuredStyles) return "styles";
  if (!onboarding.configuredUsername) return "username";
  return "preview_profile";
}

const travelStepSchema = travelSettingSchema
  .extend({
    rate_per_km: z.number().min(0),
    /** `null` = no long-distance rate. */
    long_distance_rate_per_km: z.number().min(0).nullable().optional(),
  })
  .refine(
    (travel) => travel.accommodation_by !== "client" || !!travel.base_region,
    { message: "Pick your base state for out-of-state bookings." }
  )
  .refine(
    (travel) =>
      !travel.enabled || travel.mode !== "hybrid" || !!travel.base_region,
    {
      message:
        "Pick a base location in Malaysia so your base state can be detected.",
    }
  );

export const onboardingRoleTravelSchema = z.object({
  step: z.literal("role_travel"),
  /** First selected role. Kept so older clients still validate. */
  role: userRoleSchema,
  /** One or two roles. Missing = `[role]`. */
  roles: userRolesSchema.optional(),
  charge_by: z.enum(["package", "style"]),
  travel: travelStepSchema,
});

export const onboardingInvoiceSchema = z.object({
  step: z.literal("invoice"),
  company_name: z.string().min(1),
  terms_and_conditions: z.string().min(1),
  company_registration_number: z.string().optional(),
  company_logo: z.url().optional(),
});

export const onboardingPaymentSchema = z.object({
  step: z.literal("payment"),
  method: z.enum(["manual_transfer", "payment_gateway"]),
  /** Days before the session the remaining balance is due. */
  balance_due_before: z.number().int().min(0),
  qr_image_url: z.string().url().optional(),
  payee_name: z.string().optional(),
  bank_name: z.string().optional(),
  account_number: z.string().optional(),
});

export const onboardingEventsSchema = z.object({
  step: z.literal("events"),
});

export const onboardingStylesSchema = z.object({
  step: z.literal("styles"),
});

export const onboardingUsernameSchema = z.object({
  step: z.literal("username"),
  name: z.string().min(1),
  username: z
    .string()
    .min(3)
    .regex(/^[a-z0-9_-]+$/i, "Use letters, numbers, hyphens, or underscores."),
  mobile: z.string().min(1, "Phone number is required"),
  country_code: z.string().min(1, "Country code is required"),
  profile_photo_url: z.string().trim().max(2000).optional(),
});

export const onboardingStepRequestSchema = z.discriminatedUnion("step", [
  onboardingRoleTravelSchema,
  onboardingInvoiceSchema,
  onboardingPaymentSchema,
  onboardingEventsSchema,
  onboardingStylesSchema,
  onboardingUsernameSchema,
]);

export type OnboardingStepRequest = z.infer<typeof onboardingStepRequestSchema>;

export const onboardingRequestSchema = onboardingRoleTravelSchema.omit({
  step: true,
});

export type OnboardingRequest = z.infer<typeof onboardingRequestSchema>;

/** Client-safe subset of the public user used during onboarding UI. */
export type OnboardingUser = {
  _id?: string;
  email?: string;
  role?: string;
  roles?: string[];
  name?: string;
  username?: string;
  mobile?: string;
  country_code?: string;
  profile_photo_url?: string;
  onboarding?: OnboardingProgress;
};
