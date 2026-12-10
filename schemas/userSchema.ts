import { z } from "zod";

import {
  defaultOnboardingProgress,
  onboardingProgressSchema,
} from "./onboardingSchema";
import { BIO_MAX_LENGTH } from "./bio";
import { objectIdSchema } from "./objectId";
import {
  getUserRoles,
  userRoleSchema,
  userRolesSchema,
} from "./roleSchema";
import { themeColorSchema, themePreferenceSchema } from "./themeSchema";

export {
  USER_ROLES,
  USER_ROLE_LABELS,
  chargeByDefaultsDisagree,
  formatRoleList,
  getDefaultChargeBy,
  getUserRoles,
  isCatalogRoleOffered,
  matchesServiceRole,
  resolveCatalogRole,
  sharedDefaultChargeBy,
  userRoleSchema,
  userRolesSchema,
  type UserRole,
  type UserRoles,
} from "./roleSchema";

export {
  DEFAULT_THEME,
  DEFAULT_THEME_COLOR,
  ONBOARDING_THEME_COLOR,
  themeColorSchema,
  themePreferenceSchema,
  type ThemeColor,
  type ThemePreference,
} from "./themeSchema";

export {
  defaultOnboardingProgress,
  getOnboardingResumeStep,
  isInitialOnboardingComplete,
  isOnboardingComplete,
  ONBOARDING_STEP_ORDER,
  onboardingInvoiceSchema,
  onboardingProgressSchema,
  onboardingRequestSchema,
  onboardingRoleTravelSchema,
  onboardingStepRequestSchema,
  onboardingUsernameSchema,
  type OnboardingProgress,
  type OnboardingRequest,
  type OnboardingStepId,
  type OnboardingStepRequest,
  type OnboardingUser,
} from "./onboardingSchema";

export const deferredOnboardingSchema = z.object({
  has_minimal_account: z.boolean().default(false),
  pending_earnings: z.number().default(0),
  earnings_count: z.number().default(0),
  onboarding_notifications: z.boolean().default(false),
});

export const defaultDeferredOnboarding = (): z.infer<
  typeof deferredOnboardingSchema
> => deferredOnboardingSchema.parse({});

export type DeferredOnboarding = z.infer<typeof deferredOnboardingSchema>;

export const SOCIAL_PLATFORMS = ["instagram", "tiktok", "threads"] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

/** Visibility toggles for the public profile icons. Missing = shown. */
export const SOCIAL_SHOW_KEYS = [
  "show_instagram",
  "show_tiktok",
  "show_threads",
  "show_whatsapp",
  "show_email",
] as const;
export type SocialShowKey = (typeof SOCIAL_SHOW_KEYS)[number];

export const socialLinksSchema = z.object({
  instagram: z.string().optional(),
  tiktok: z.string().optional(),
  threads: z.string().optional(),
  show_instagram: z.boolean().optional(),
  show_tiktok: z.boolean().optional(),
  show_threads: z.boolean().optional(),
  show_whatsapp: z.boolean().optional(),
  show_email: z.boolean().optional(),
});

export type SocialLinks = z.infer<typeof socialLinksSchema>;

export function isSocialLinkShown(
  links: SocialLinks | undefined | null,
  key: SocialShowKey
) {
  return links?.[key] !== false;
}

/** Which scheduler this account uses. Missing means the listed time slots. */
export const schedulingModeSchema = z.enum(["dynamic", "slot"]);
export type SchedulingMode = z.infer<typeof schedulingModeSchema>;

export const userSchema = z.object({
  _id: objectIdSchema.optional(),
  email: z.email(),
  /** Omitted for Google-only or Apple-only accounts; set later if they create a password. */
  password: z.string().min(1).optional(),
  google_id: z.string().min(1).optional(),
  /** Stable Sign in with Apple user id (`sub`). */
  apple_id: z.string().min(1).optional(),
  // filled in later during onboarding
  username: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  /** First role. Kept in sync with `roles[0]` so older readers still work. */
  role: userRoleSchema.optional(),
  /** One or two roles. Missing on older accounts = `[role]`. */
  roles: userRolesSchema.optional(),
  mobile: z.string().min(1).optional(),
  country_code: z.string().min(1).optional(),
  language: z.string().min(1).optional(),
  profile_photo_url: z.string().optional(),
  bio: z.string().optional(),
  social_links: socialLinksSchema.optional(),
  /** Applies to the dashboard and this user's public client pages. */
  theme: themePreferenceSchema.optional(),
  theme_color: themeColorSchema.optional(),
  stripe_account_id: z.string().optional(),
  is_stripe_connected: z.boolean().default(false),
  deferred_onboarding: deferredOnboardingSchema.default(() =>
    defaultDeferredOnboarding()
  ),
  onboarding: onboardingProgressSchema.default(() => defaultOnboardingProgress()),
  /** Dashboard notifications at or before this time count as read. */
  notifications_seen_at: z.coerce.date().optional(),
  /** Notification ids read individually after `notifications_seen_at`. */
  notifications_read_ids: z.array(z.string()).optional(),
  /**
   * `dynamic` is ready-by scheduling. Missing or `slot` keeps listed time slots.
   * Set in the database; profile and onboarding cannot change it.
   */
  scheduling: schedulingModeSchema.nullish(),
  created_at: z.coerce.date().optional(),
  updated_at: z.coerce.date().optional(),
});

export const userOnboardingSchema = userSchema;

// What the signup API accepts (only mandatory fields)
export const signupUserSchema = userSchema.pick({
  email: true,
  password: true,
});
// What profile update accepts (all optional except what you require)
export const updateUserSchema = userSchema
  .omit({ email: true, password: true, onboarding: true, scheduling: true })
  .extend({
    // Zod 4 applies .default() even inside .partial(), which would reset
    // these on every partial update.
    is_stripe_connected: z.boolean().optional(),
    onboarding: onboardingProgressSchema.partial().optional(),
    deferred_onboarding: deferredOnboardingSchema.partial().optional(),
  })
  .partial();

export const publicUserSchema = userSchema.omit({
  password: true,
  onboarding: true,
  google_id: true,
  apple_id: true,
});

/** Safe fields exposed on the public booking / profile page. */
export const publicProfileSchema = z.object({
  name: z.string().optional(),
  username: z.string().optional(),
  role: userRoleSchema.optional(),
  /** One or two roles, in the order they were chosen. Missing = `[role]`. */
  roles: userRolesSchema.optional(),
  profile_photo_url: z.string().optional(),
  bio: z.string().optional(),
  mobile: z.string().optional(),
  country_code: z.string().optional(),
  /** Account email when `social_links.show_email` is on. Missing = not shown. */
  email: z.string().optional(),
  social_links: socialLinksSchema.optional(),
});

// Server/session-safe user: keep onboarding (no password).
export const sessionUserSchema = userSchema.omit({ password: true });

export type PublicUser = z.infer<typeof publicUserSchema>;
export type PublicProfile = z.infer<typeof publicProfileSchema>;
export type SessionUser = z.infer<typeof sessionUserSchema>;
export type User = z.infer<typeof userSchema>;

export type SignupUser = z.infer<typeof signupUserSchema>;
export type UpdateUser = z.infer<typeof updateUserSchema>;

const optionalSocialUrl = z.string().trim().max(300);

/** Dashboard profile edits — excludes email/password and internal fields. */
export const profileUpdateSchema = z.object({
  name: z.string().min(1, "Name is required"),
  username: z
    .string()
    .min(3, "Username must be at least 3 characters")
    .regex(/^[a-z0-9_-]+$/i, "Use letters, numbers, hyphens, or underscores."),
  mobile: z.string().min(1, "Phone number is required"),
  country_code: z.string().min(1, "Country code is required"),
  profile_photo_url: z.string().trim().max(2000).optional(),
  bio: z
    .string()
    .trim()
    .max(BIO_MAX_LENGTH, `Bio must be ${BIO_MAX_LENGTH} characters or fewer.`)
    .optional(),
  social_links: z
    .object({
      instagram: optionalSocialUrl.optional(),
      tiktok: optionalSocialUrl.optional(),
      threads: optionalSocialUrl.optional(),
      show_instagram: z.boolean().optional(),
      show_tiktok: z.boolean().optional(),
      show_threads: z.boolean().optional(),
      show_whatsapp: z.boolean().optional(),
      show_email: z.boolean().optional(),
    })
    .optional(),
});

export type ProfileUpdate = z.infer<typeof profileUpdateSchema>;

/** Photo-only update — saved immediately on upload without the full profile form. */
export const profilePhotoUpdateSchema = z.object({
  profile_photo_url: z.string().trim().max(2000),
});

export type ProfilePhotoUpdate = z.infer<typeof profilePhotoUpdateSchema>;

export function toPublicProfile(user: User): PublicProfile {
  const links = user.social_links;
  const social_links: SocialLinks = {};

  for (const key of SOCIAL_PLATFORMS) {
    const value = links?.[key]?.trim();
    if (value && isSocialLinkShown(links, `show_${key}`)) {
      social_links[key] = value;
    }
  }
  if (links?.show_whatsapp === false) {
    social_links.show_whatsapp = false;
  }

  const roles = getUserRoles(user);
  return publicProfileSchema.parse({
    name: user.name,
    username: user.username,
    role: roles[0] ?? user.role,
    ...(roles.length > 0 ? { roles } : {}),
    profile_photo_url: user.profile_photo_url,
    bio: user.bio,
    mobile: user.mobile,
    country_code: user.country_code,
    // Email was never public before — only show after an explicit opt-in save.
    ...(links?.show_email === true && user.email
      ? { email: user.email }
      : {}),
    social_links:
      Object.keys(social_links).length > 0 ? social_links : undefined,
  });
}

/** Normalize empty strings out of social_links before persist. Hidden flags stay. */
export function normalizeSocialLinks(
  links: ProfileUpdate["social_links"] | SocialLinks | undefined
): SocialLinks | undefined {
  if (!links) return undefined;

  const cleaned: SocialLinks = {};
  for (const key of SOCIAL_PLATFORMS) {
    const value = links[key]?.trim();
    if (value) cleaned[key] = value;
  }
  for (const key of SOCIAL_SHOW_KEYS) {
    if (links[key] === false) cleaned[key] = false;
    // Email defaults on in the form but stays private until saved as true.
    if (key === "show_email" && links[key] === true) cleaned[key] = true;
  }

  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}
