import { z } from "zod";

import { addressSchema } from "@/schemas/addressSchema";

export const timeBlockTypeSchema = z.enum(["unavailable", "travel"]);

export const timeBlockRecurrenceSchema = z.object({
  frequency: z.enum(["daily", "weekly"]),
  /** 0 = Sunday … 6 = Saturday. Weekly only. */
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  /** Inclusive YYYY-MM-DD. */
  until: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

const timeBlockObjectSchema = z.object({
  user_id: z.string().min(1),
  title: z.string().trim().min(1).max(80),
  type: timeBlockTypeSchema,
  start: z.coerce.date(),
  end: z.coerce.date(),
  location: addressSchema.optional(),
  recurrence: timeBlockRecurrenceSchema.optional(),
  created_at: z.coerce.date().optional(),
  updated_at: z.coerce.date().optional(),
});

function refineTimeBlock(
  block: { start: Date; end: Date },
  ctx: z.RefinementCtx
) {
  if (block.start >= block.end) {
    ctx.addIssue({
      code: "custom",
      message: "End time must be after start time",
      path: ["end"],
    });
  }
}

export const timeBlockSchema = timeBlockObjectSchema.superRefine(refineTimeBlock);

export const timeBlockInputSchema = timeBlockObjectSchema
  .omit({
    user_id: true,
    created_at: true,
    updated_at: true,
  })
  .superRefine(refineTimeBlock);

export type TimeBlock = z.infer<typeof timeBlockSchema>;
export type TimeBlockInput = z.infer<typeof timeBlockInputSchema>;
export type TimeBlockType = z.infer<typeof timeBlockTypeSchema>;
