import { z } from "zod";

import { depositTypeSchema } from "@/schemas/packageSchema";
import { durationMinutesSchema } from "@/schemas/settingSchema";
import { userRoleSchema } from "@/schemas/roleSchema";

export const styleVariantSchema = z.object({
    name: z.string().min(1),
    order: z.number(),
    image_url: z.string().optional(),
    price: z.number(),
    deposit: z.number(),
    deposit_type: depositTypeSchema.optional(),
    /** Charging by event: added on top of the event price when a client picks it (missing/0 = none). */
    event_extra_price: z.number().min(0).optional(),
    /** When set, replaces the event or session duration for a booking that picks this variant. */
    duration_minutes: durationMinutesSchema.optional(),
});

export const styleSchema = z.object({
    user_id: z.string(),
    name: z.string().min(1),
    order: z.number(),
    /** Which of the freelancer's roles this style is for. Missing = their first role. */
    role: userRoleSchema.optional(),
    variants: z.array(styleVariantSchema),
    created_at: z.coerce.date().optional(),
    updated_at: z.coerce.date().optional(),
});

export const styleInputSchema = styleSchema.omit({
    user_id: true,
    created_at: true,
    updated_at: true,
});

export const styleUpdateSchema = styleInputSchema.partial();

export type Style = z.infer<typeof styleSchema>;
export type StyleInput = z.infer<typeof styleInputSchema>;
export type StyleUpdate = z.infer<typeof styleUpdateSchema>;
