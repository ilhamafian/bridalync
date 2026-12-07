import { createResponse, handleError } from "@/utils/apiHelper";
import { requireDashboardFreelancer } from "@/utils/apple/session";
import { buildAppleCalendarSyncPlan } from "@/utils/apple/syncPlan";

export async function GET() {
  try {
    const freelancer = await requireDashboardFreelancer();
    if (!freelancer) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const plan = await buildAppleCalendarSyncPlan(freelancer.userId);
    return createResponse(plan);
  } catch (error) {
    return handleError(error);
  }
}
