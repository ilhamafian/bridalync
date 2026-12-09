import { NextRequest } from "next/server";
import { z } from "zod";

import { UserModel } from "@/models/User";
import { toIdString } from "@/schemas/objectId";
import {
  getUserRoles,
  isOnboardingComplete,
  userRoleSchema,
  userRolesSchema,
} from "@/schemas/userSchema";
import { createResponse, handleError } from "@/utils/apiHelper";
import { getSessionUser } from "@/utils/auth/session";
import { syncRoleCatalog } from "@/utils/booking/defaultCatalog.server";
import { refreshSession } from "@/utils/onboarding/progress";

const updateRoleSchema = z.union([
  z.object({ roles: userRolesSchema }),
  z.object({ role: userRoleSchema }),
]);

/**
 * Changes the account's roles (one or two). Settings stay as they are.
 * Untagged catalog items stay on the previous sole role. A new role with no
 * events is seeded. Removing a role keeps its items and hides them from clients.
 */
export async function PUT(req: NextRequest) {
  try {
    const user = await getSessionUser();
    const userId = toIdString(user?._id);
    if (!user || !userId || !isOnboardingComplete(user.onboarding)) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const parsed = updateRoleSchema.safeParse(await req.json());
    if (!parsed.success) {
      return createResponse({ error: parsed.error.format() }, 400);
    }

    const roles = "roles" in parsed.data ? parsed.data.roles : [parsed.data.role];
    const previous = getUserRoles(user);
    await new UserModel().setRoles(userId, roles);
    await syncRoleCatalog(userId, previous, roles);
    await refreshSession(userId);
    return createResponse({ roles, role: roles[0] });
  } catch (error) {
    return handleError(error);
  }
}
