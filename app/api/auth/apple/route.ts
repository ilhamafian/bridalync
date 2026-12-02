import { NextRequest } from "next/server";

import { authHandoffModel } from "@/models/AuthHandoff";
import { createResponse, handleError } from "@/utils/apiHelper";
import { AppleTokenError, verifyAppleIdentityToken } from "@/utils/auth/apple-token";
import { googleAuthRedirectPath } from "@/utils/auth/google-auth";
import { setAuthSession } from "@/utils/auth/session";
import { BETA_NOT_ALLOWED_CODE } from "@/utils/auth/signup";
import { SocialAuthError, authenticateSocialAccount } from "@/utils/auth/social-auth";

function cleanName(value: unknown) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 80);
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as {
      identityToken?: unknown;
      nonce?: unknown;
      intent?: unknown;
      givenName?: unknown;
      familyName?: unknown;
    } | null;

    const identityToken =
      typeof body?.identityToken === "string" ? body.identityToken : "";
    const nonce = typeof body?.nonce === "string" ? body.nonce : "";
    const intent = body?.intent === "signup" ? "signup" : "login";

    if (!identityToken || identityToken.length > 8000 || nonce.length < 16) {
      return createResponse({ error: "Apple sign-in failed. Try again." }, 400);
    }

    const identity = await verifyAppleIdentityToken(identityToken, nonce);
    const fresh = await authHandoffModel.claimNonce(nonce);
    if (!fresh) {
      return createResponse({ error: "Apple sign-in expired. Try again." }, 401);
    }

    const name = [cleanName(body?.givenName), cleanName(body?.familyName)]
      .filter(Boolean)
      .join(" ");

    const user = await authenticateSocialAccount({
      provider: "apple",
      subject: identity.sub,
      email: identity.email,
      emailVerified: identity.emailVerified,
      ...(name ? { name } : {}),
      intent,
    });

    await setAuthSession(user);
    return createResponse({ redirectTo: googleAuthRedirectPath(user) });
  } catch (error) {
    if (error instanceof SocialAuthError) {
      const status = error.code === "ACCOUNT_CONFLICT" ? 409 : 403;
      return createResponse(
        {
          error: error.message,
          ...(error.code === "BETA_NOT_ALLOWED"
            ? { code: BETA_NOT_ALLOWED_CODE }
            : { code: error.code }),
        },
        status
      );
    }

    if (error instanceof AppleTokenError) {
      console.error("Apple identity token rejected:", error.message);
      return createResponse({ error: "Apple sign-in failed. Try again." }, 401);
    }

    return handleError(error);
  }
}
