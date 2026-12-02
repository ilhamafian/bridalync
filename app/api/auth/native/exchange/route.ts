import { NextRequest } from "next/server";

import { authHandoffModel } from "@/models/AuthHandoff";
import { UserModel } from "@/models/User";
import { sessionUserSchema } from "@/schemas/userSchema";
import { createResponse, handleError } from "@/utils/apiHelper";
import { googleAuthRedirectPath } from "@/utils/auth/google-auth";
import { setAuthSession } from "@/utils/auth/session";

/** Trades the one-time code from the iOS auth sheet for the WebView session cookie. */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
    const code = typeof body?.code === "string" ? body.code : "";
    const userId = await authHandoffModel.consume(code, "session");
    if (!userId) {
      return createResponse({ error: "Sign-in expired. Try again." }, 401);
    }

    const user = await new UserModel().findById(userId);
    const parsed = user ? sessionUserSchema.safeParse(user) : null;
    if (!parsed?.success) {
      return createResponse({ error: "Sign-in expired. Try again." }, 401);
    }

    await setAuthSession(parsed.data);
    return createResponse({ redirectTo: googleAuthRedirectPath(parsed.data) });
  } catch (error) {
    return handleError(error);
  }
}
