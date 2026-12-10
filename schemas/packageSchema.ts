import { z } from "zod";

import { userRoleSchema } from "@/schemas/roleSchema";
import { durationMinutesSchema, regionPricesSchema } from "@/schemas/settingSchema";

export const packageDayModeSchema = z.enum(["same_day", "different_day"]);

/** `default` = client can choose venue or walk-in; `disabled` = no walk-in; `only` = walk-in only. */
export const packageWalkInModeSchema = z.enum(["default", "disabled", "only"]);

/** `fixed` = deposit in RM; `percent` = deposit is a percentage of the price charged. Missing = fixed. */
export const depositTypeSchema = z.enum(["fixed", "percent"]);

export const packageSessionSchema = z.object({
    name: z.string().trim().min(1),
    order: z.number(),
    /** Overrides the event duration for this session. Missing = the event duration. */
    duration_minutes: durationMinutesSchema.optional(),
});

export const packageSchema = z.object({
    name: z.string().min(1),
    description: z.string().optional(),
    price: z.number().optional(),
    deposit: z.number().optional(),
    deposit_type: depositTypeSchema.optional(),
    /** Full event price per region, used when travel is charged by region per event. */
    region_prices: regionPricesSchema.optional(),
    /** Missing on events created before multi-session events = one session named after the event. */
    sessions: z.array(packageSessionSchema).min(1).optional(),
    /** Whether every session is on the same date or each on its own date; missing = same day. */
    day_mode: packageDayModeSchema.optional(),
    /** Whether clients can choose walk-in, cannot walk-in, or must walk-in. Missing = default. */
    walk_in_mode: packageWalkInModeSchema.optional(),
    /** Which of the freelancer's roles this event is for. Missing = their first role. */
    role: userRoleSchema.optional(),
    /** How long each session takes, unless that session or the chosen style overrides it. */
    duration_minutes: durationMinutesSchema.optional(),
    order: z.number(),
    user_id: z.string(),
    created_at: z.coerce.date().optional(),
    updated_at: z.coerce.date().optional(),
});

export const packageInputSchema = packageSchema.omit({
    user_id: true,
    created_at: true,
    updated_at: true,
});

export const packageUpdateSchema = packageInputSchema.partial();

export type Package = z.infer<typeof packageSchema>;
export type PackageInput = z.infer<typeof packageInputSchema>;
export type PackageUpdate = z.infer<typeof packageUpdateSchema>;
export type PackageDayMode = z.infer<typeof packageDayModeSchema>;
export type PackageWalkInMode = z.infer<typeof packageWalkInModeSchema>;
export type DepositType = z.infer<typeof depositTypeSchema>;
export type PackageSession = z.infer<typeof packageSessionSchema>;
