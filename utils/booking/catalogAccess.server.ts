import { toIdString } from "@/schemas/objectId";
import { getUserRoles, type UserRole } from "@/schemas/roleSchema";
import { isOnboardingComplete, type SessionUser } from "@/schemas/userSchema";
import { getSessionUser } from "@/utils/auth/session";
import { accountUsesLooks, accountUsesStyles } from "@/utils/styleTerms";

export async function requireCatalogUser(
  kind: "any" | "styles" | "looks"
): Promise<{ user: SessionUser; userId: string; roles: UserRole[] } | null> {
  const user = await getSessionUser();
  const userId = toIdString(user?._id);
  if (!user || !userId || !isOnboardingComplete(user.onboarding)) return null;
  const roles = getUserRoles(user);
  if (kind === "styles" && roles.length > 0 && !accountUsesStyles(roles)) {
    return null;
  }
  if (kind === "looks" && !accountUsesLooks(roles)) return null;
  return { user, userId, roles };
}
