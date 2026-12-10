import { z } from "zod";

import { addressSchema } from "@/schemas/addressSchema";
import {
    clockRangeSchema,
    DURATION_MINUTES_MAX,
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
    /** Occupied span. Legacy bookings may cover several slots; new ones are start plus duration. */
    time_slot: clockRangeSchema,
    /** Consecutive slots covered by `time_slot`; missing = 1. Each slot is charged the session price. */
    slot_count: z.number().int().min(1).optional(),
    /** Resolved length when the booking was saved. Missing on older rows; the span is `time_slot`. */
    duration_minutes: z.number().int().min(1).max(DURATION_MINUTES_MAX).optional(),
    /** `time_slot.endTime` is on the next calendar day. */
    ends_next_day: z.boolean().optional(),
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

/** A span may cross midnight only when `ends_next_day` is set. Applied after omit/extend. */
export function refineSessionSpan(
    session: {
        ends_next_day?: boolean;
        time_slot: { startTime: string; endTime: string };
    },
    ctx: z.RefinementCtx
) {
    if (session.ends_next_day) return;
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
