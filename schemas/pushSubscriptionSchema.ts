import { z } from "zod";

import { objectIdSchema } from "./objectId";

export const pushSubscriptionKeysSchema = z.object({
  p256dh: z.string().min(1),
  auth: z.string().min(1),
});

export const apnsEnvironmentSchema = z.enum(["sandbox", "production"]);

export const pushSubscriptionSchema = z.object({
  _id: objectIdSchema.optional(),
  userId: z.string().min(1),
  /** Missing on rows saved before the iOS app. Those are web push subscriptions. */
  platform: z.enum(["web", "ios"]).default("web"),
  endpoint: z.string().min(1),
  keys: pushSubscriptionKeysSchema.optional(),
  token: z.string().min(1).optional(),
  apnsEnvironment: apnsEnvironmentSchema.optional(),
  expirationTime: z.number().nullable().optional(),
  userAgent: z.string().optional(),
  created_at: z.coerce.date().optional(),
  updated_at: z.coerce.date().optional(),
});

export const webPushSubscriptionInputSchema = z.object({
  platform: z.literal("web").optional(),
  endpoint: z.url(),
  keys: pushSubscriptionKeysSchema,
  expirationTime: z.number().nullable().optional(),
});

export const iosPushSubscriptionInputSchema = z.object({
  platform: z.literal("ios"),
  token: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[0-9a-f]{32,}$/, "Invalid APNs device token"),
  environment: apnsEnvironmentSchema,
});

export const pushSubscriptionInputSchema = z.union([
  iosPushSubscriptionInputSchema,
  webPushSubscriptionInputSchema,
]);

export type PushSubscriptionRecord = z.infer<typeof pushSubscriptionSchema>;
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionInputSchema>;
