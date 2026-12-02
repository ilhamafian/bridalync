import { NextRequest, NextResponse } from "next/server";

import { authHandoffModel } from "@/models/AuthHandoff";
import { toIdString } from "@/schemas/objectId";
import { getSessionUser } from "@/utils/auth/session";
import { getAppUrl } from "@/utils/appUrl";
import {
  applyOAuthCookie,
  buildGoogleAuthUrl,
  redirectToAppAuth,
  type GoogleOAuthIntent,
} from "@/utils/google/oauth";

function parseIntent(value: string | null): GoogleOAuthIntent {
  if (value === "signup" || value === "calendar") return value;
  return "login";
}

function appReturn(value: string | null) {
  return value === "app" ? ("app" as const) : undefined;
}

export async function GET(req: NextRequest) {
  const intent = parseIntent(req.nextUrl.searchParams.get("intent"));
  const returnTo = appReturn(req.nextUrl.searchParams.get("return"));

  try {
    let userId: string | undefined;

    if (intent === "calendar") {
      const handoff = req.nextUrl.searchParams.get("handoff");
      if (handoff) {
        const consumed = await authHandoffModel.consume(handoff, "calendar_user");
        if (!consumed) {
          if (returnTo === "app") {
            return redirectToAppAuth({ calendar_error: "failed" });
          }
          return NextResponse.redirect(
            `${getAppUrl()}/dashboard/settings/google-calendar?google_error=failed`
          );
        }
        userId = consumed;
      } else {
        const user = await getSessionUser();
        userId = user ? toIdString(user._id) : "";
        if (!userId) {
          if (returnTo === "app") {
            return redirectToAppAuth({ error: "google_failed" });
          }
          return NextResponse.redirect(`${getAppUrl()}/auth`);
        }
      }
    }

    const { url, cookieValue } = buildGoogleAuthUrl(intent, { returnTo, userId });
    const response = NextResponse.redirect(url);
    applyOAuthCookie(response, cookieValue);
    return response;
  } catch (error) {
    console.error("Google OAuth start failed:", error);
    if (returnTo === "app") {
      return redirectToAppAuth(
        intent === "calendar"
          ? { calendar_error: "config" }
          : { error: "google_config" }
      );
    }
    if (intent === "calendar") {
      return NextResponse.redirect(
        `${getAppUrl()}/dashboard/settings/google-calendar?google_error=config`
      );
    }
    return NextResponse.redirect(`${getAppUrl()}/auth?error=google_config`);
  }
}
