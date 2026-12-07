import { toIdString } from "@/schemas/objectId";
import { isOnboardingComplete } from "@/schemas/userSchema";
import { getSessionUser } from "@/utils/auth/session";

export async function requireDashboardFreelancer() {
  const user = await getSessionUser();
  if (!user || !isOnboardingComplete(user.onboarding)) return null;
  const userId = toIdString(user._id);
  const username = user.username?.trim().toLowerCase();
  if (!userId || !username) return null;
  return { userId, username };
}
