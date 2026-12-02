import { NextRequest, NextResponse } from "next/server";

import { authHandoffModel } from "@/models/AuthHandoff";
import { toIdString } from "@/schemas/objectId";
import {
  authenticateGoogleProfile,
  GoogleAuthError,
  googleAuthRedirectPath,
} from "@/utils/auth/google-auth";
import { applyAuthSessionCookie, getSessionUser } from "@/utils/auth/session";
import { getAppUrl } from "@/utils/appUrl";
import { saveGoogleCalendarConnection } from "@/utils/google/calendarConnection";
import { scheduleUpcomingBookingsCalendarSync } from "@/utils/google/syncBookingCalendar";
import {
  authErrorRedirect,
  calendarRedirect,
  clearCalendarTokenCookie,
  clearOAuthCookie,
  exchangeGoogleCode,
  fetchGoogleUserInfo,
  readOAuthAttempt,
  redirectToAppAuth,
} from "@/utils/google/oauth";

const GOOGLE_AUTH_ERROR_CODES = {
  BETA_NOT_ALLOWED: "google_beta",
  SIGNUP_DISABLED: "google_signup",
  EMAIL_UNVERIFIED: "google_email",
  ACCOUNT_CONFLICT: "google_conflict",
} as const;

export async function GET(req: NextRequest) {
  const oauth = await readOAuthAttempt(req.nextUrl.searchParams.get("state"));
  const errorParam = req.nextUrl.searchParams.get("error");

  if (errorParam) {
    const denied = errorParam === "access_denied";
    if (oauth?.returnTo === "app") {
      const response = redirectToAppAuth(
        oauth.intent === "calendar"
          ? { calendar_error: denied ? "denied" : "failed" }
          : { error: denied ? "google_denied" : "google_failed" }
      );
      clearOAuthCookie(response);
      return response;
    }

    const response =
      oauth?.intent === "calendar"
        ? calendarRedirect({
            google_error: denied ? "denied" : "failed",
          })
        : authErrorRedirect(denied ? "google_denied" : "google_failed");
    clearOAuthCookie(response);
    return response;
  }

  const code = req.nextUrl.searchParams.get("code");
  if (!code || !oauth) {
    if (oauth?.returnTo === "app") {
      const response = redirectToAppAuth(
        oauth.intent === "calendar"
          ? { calendar_error: "failed" }
          : { error: "google_failed" }
      );
      clearOAuthCookie(response);
      return response;
    }
    const response = authErrorRedirect("google_failed");
    clearOAuthCookie(response);
    return response;
  }

  try {
    const tokens = await exchangeGoogleCode(code, oauth.verifier);

    if (oauth.intent === "calendar") {
      const sessionUser = await getSessionUser();
      const userId =
        oauth.userId || (sessionUser ? toIdString(sessionUser._id) : "");
      if (!userId) {
        if (oauth.returnTo === "app") {
          const response = redirectToAppAuth({ error: "google_failed" });
          clearOAuthCookie(response);
          return response;
        }
        const response = NextResponse.redirect(`${getAppUrl()}/auth`);
        clearOAuthCookie(response);
        return response;
      }
      if (!tokens.access_token) {
        if (oauth.returnTo === "app") {
          const response = redirectToAppAuth({ calendar_error: "failed" });
          clearOAuthCookie(response);
          return response;
        }
        const response = calendarRedirect({ google_error: "failed" });
        clearOAuthCookie(response);
        return response;
      }

      const saved = await saveGoogleCalendarConnection(userId, tokens);
      if (saved) scheduleUpcomingBookingsCalendarSync(userId);

      const response =
        oauth.returnTo === "app"
          ? redirectToAppAuth(
              saved ? { calendar: "connected" } : { calendar_error: "failed" }
            )
          : calendarRedirect(
              saved ? { google: "connected" } : { google_error: "failed" }
            );
      clearOAuthCookie(response);
      clearCalendarTokenCookie(response);
      return response;
    }

    const profile = await fetchGoogleUserInfo(tokens.access_token);
    const user = await authenticateGoogleProfile(
      profile,
      oauth.intent === "signup" ? "signup" : "login"
    );

    if (oauth.returnTo === "app") {
      const userId = toIdString(user._id);
      if (!userId) {
        const response = redirectToAppAuth({ error: "google_failed" });
        clearOAuthCookie(response);
        return response;
      }
      const handoff = await authHandoffModel.createCode(userId, "session");
      const response = redirectToAppAuth({ handoff });
      clearOAuthCookie(response);
      return response;
    }

    const response = NextResponse.redirect(
      `${getAppUrl()}${googleAuthRedirectPath(user)}`
    );
    clearOAuthCookie(response);
    applyAuthSessionCookie(response, user);
    return response;
  } catch (error) {
    console.error("Google OAuth callback failed:", error);

    if (error instanceof GoogleAuthError) {
      const errorCode = GOOGLE_AUTH_ERROR_CODES[error.code];
      if (oauth.returnTo === "app") {
        const response = redirectToAppAuth({ error: errorCode });
        clearOAuthCookie(response);
        return response;
      }
      const response = authErrorRedirect(errorCode);
      clearOAuthCookie(response);
      return response;
    }

    if (oauth.returnTo === "app") {
      const response = redirectToAppAuth(
        oauth.intent === "calendar"
          ? { calendar_error: "failed" }
          : { error: "google_failed" }
      );
      clearOAuthCookie(response);
      return response;
    }

    const response =
      oauth.intent === "calendar"
        ? calendarRedirect({ google_error: "failed" })
        : authErrorRedirect("google_failed");
    clearOAuthCookie(response);
    return response;
  }
}
