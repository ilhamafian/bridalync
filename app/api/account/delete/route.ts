import { toIdString } from "@/schemas/objectId";
import { deleteAccount } from "@/utils/account/deleteAccount";
import { createResponse, handleError } from "@/utils/apiHelper";
import { clearAuthSession, getSessionUser } from "@/utils/auth/session";

export async function POST() {
  try {
    const user = await getSessionUser();
    const userId = user ? toIdString(user._id) : "";
    if (!user || !userId || !user.email) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    await deleteAccount(userId, user.email);
    await clearAuthSession();
    return createResponse({ redirectTo: "/auth" }, 200);
  } catch (error) {
    return handleError(error);
  }
}
