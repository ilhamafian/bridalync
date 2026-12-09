import { z } from "zod";

export const styleImageSchema = z.object({
  user_id: z.string(),
  url: z.string().url(),
  created_at: z.coerce.date().optional(),
});

export const styleImageBulkInputSchema = z.object({
  urls: z.array(z.string().url()).min(1).max(50),
});

export const styleImageUpdateSchema = z.object({
  url: z.string().url(),
});

export type StyleImage = z.infer<typeof styleImageSchema>;

export type StyleImageItem = {
  _id: string;
  url: string;
};
