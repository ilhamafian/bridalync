import { z } from "zod";

import { addressSchema } from "@/schemas/addressSchema";
import {
    clockRangeSchema,
    regionIdSchema,
    timeOfDaySchema,
} from "./settingSchema";

export const sessionObjectSchema = z.object({
    status: z.enum(["scheduled", "completed", "cancelled", "rescheduled"]),
    name: z.string(),
    packageId: z.string().min(1),
    styleId: z.string().optional(),
    styleName: z.string().optional(),
    order: z.number(),
    date: z.coerce.date(),
    /** Occupied span. Legacy bookings may cover several consecutive slots; new ones use one listed slot. */
    time_slot: clockRangeSchema,
    /** Consecutive slots covered by `time_slot`; missing = 1. Each slot is charged the session price. */
    slot_count: z.number().int().min(1).optional(),
    /** HH:mm the client must be ready by; required on public bookings, missing on older/imported ones. */
    ready_by: timeOfDaySchema.optional(),
    /** Optional for calendar imports; stylists add it later from the dashboard. */
    location: addressSchema.optional(),
    /**
     * Client comes to the stylist's saved place. The server stores that address
     * and does not charge travel or a state price.
     */
    walk_in: z.boolean().optional(),
    /** Venue's state, set server-side when it was looked up (`null` = outside every region). */
    region: regionIdSchema.nullable().optional(),
});

/** End time must be after the start. Applied after omit/extend. */
export function refineSessionSpan(
    session: {
        time_slot: { startTime: string; endTime: string };
    },
    ctx: z.RefinementCtx
) {
    if (session.time_slot.startTime >= session.time_slot.endTime) {
        ctx.addIssue({
            code: "custom",
            message: "End time must be after start time",
            path: ["time_slot", "endTime"],
        });
    }
}

export const sessionSchema = sessionObjectSchema.superRefine(refineSessionSpan);

export type Session = z.infer<typeof sessionSchema>;

/** In-progress session while the client fills the booking form */
export const sessionFormSchema = sessionObjectSchema
    .omit({ location: true })
    .extend({
        client_key: z.string(),
        location: addressSchema.optional(),
    })
    .superRefine(refineSessionSpan);

export type SessionForm = z.infer<typeof sessionFormSchema>;

export function toDbSession(form: SessionForm): Session {
    const { client_key: _clientKey, ...rest } = form;
    return sessionSchema.parse(rest);
}
