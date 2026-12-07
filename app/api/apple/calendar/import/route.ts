import { NextRequest } from "next/server";
import { z } from "zod";

import { createResponse, handleError } from "@/utils/apiHelper";
import { importAppleCalendarEvents } from "@/utils/apple/importEvents";
import { requireDashboardFreelancer } from "@/utils/apple/session";

const importRequestSchema = z.object({
  events: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(1),
        start: z.string().min(1),
        end: z.string().min(1),
        dateLabel: z.string(),
        timeLabel: z.string(),
        alreadyImported: z.boolean(),
        conflict: z.boolean(),
      })
    )
    .min(1)
    .max(100),
});

export async function POST(req: NextRequest) {
  try {
    const freelancer = await requireDashboardFreelancer();
    if (!freelancer) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const parsed = importRequestSchema.safeParse(await req.json());
    if (!parsed.success) {
      return createResponse({ error: parsed.error.format() }, 400);
    }

    const result = await importAppleCalendarEvents({
      freelancerUserId: freelancer.userId,
      freelancerUsername: freelancer.username,
      events: parsed.data.events,
    });
    return createResponse(result, 201);
  } catch (error) {
    return handleError(error);
  }
}
