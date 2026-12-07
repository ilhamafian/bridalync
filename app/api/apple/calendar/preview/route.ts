import { NextRequest } from "next/server";
import { z } from "zod";

import { createResponse, handleError } from "@/utils/apiHelper";
import { previewAppleCalendarEvents } from "@/utils/apple/importEvents";
import { requireDashboardFreelancer } from "@/utils/apple/session";

const previewRequestSchema = z.object({
  events: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(1),
        start: z.string().min(1),
        end: z.string().min(1),
      })
    )
    .max(500),
});

export async function POST(req: NextRequest) {
  try {
    const freelancer = await requireDashboardFreelancer();
    if (!freelancer) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const parsed = previewRequestSchema.safeParse(await req.json());
    if (!parsed.success) {
      return createResponse({ error: parsed.error.format() }, 400);
    }

    const preview = await previewAppleCalendarEvents({
      freelancerUserId: freelancer.userId,
      events: parsed.data.events,
    });
    return createResponse(preview);
  } catch (error) {
    return handleError(error);
  }
}
