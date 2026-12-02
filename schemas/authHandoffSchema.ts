import { z } from "zod";

import { objectIdSchema } from "./objectId";

export const authHandoffPurposes = [
  "session",
  "calendar_user",
  "apple_nonce",
] as const;

export const authHandoffSchema = z.object({
  _id: objectIdSchema.optional(),
  code_hash: z.string().min(1),
  user_id: z.string().min(1),
  purpose: z.enum(authHandoffPurposes),
  exp: z.coerce.date(),
  created_at: z.coerce.date().optional(),
  updated_at: z.coerce.date().optional(),
});

export type AuthHandoffPurpose = (typeof authHandoffPurposes)[number];
export type AuthHandoff = z.infer<typeof authHandoffSchema>;
