import { authHandoffModel } from "@/models/AuthHandoff";
import { toIdString } from "@/schemas/objectId";
import { createResponse, handleError } from "@/utils/apiHelper";
import { getSessionUser } from "@/utils/auth/session";

/** Lets the iOS auth sheet start Calendar connect as the WebView's signed-in user. */
export async function POST() {
  try {
    const user = await getSessionUser();
    const userId = user ? toIdString(user._id) : "";
    if (!userId) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const handoff = await authHandoffModel.createCode(userId, "calendar_user");
    return createResponse({ handoff });
  } catch (error) {
    return handleError(error);
  }
}
