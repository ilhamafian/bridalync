import {
  isOnboardingComplete,
  type SessionUser,
} from "@/schemas/userSchema";
import {
  authenticateSocialAccount,
  SocialAuthError,
} from "@/utils/auth/social-auth";
import { isGoogleEmailVerified, type GoogleUserInfo } from "@/utils/google/oauth";

export class GoogleAuthError extends SocialAuthError {
  constructor(code: SocialAuthError["code"], message: string) {
    super(code, message);
    this.name = "GoogleAuthError";
  }
}

export async function authenticateGoogleProfile(
  profile: GoogleUserInfo,
  intent: "login" | "signup"
): Promise<SessionUser> {
  try {
    return await authenticateSocialAccount({
      provider: "google",
      subject: profile.sub,
      email: profile.email,
      emailVerified: isGoogleEmailVerified(profile),
      name: profile.name,
      picture: profile.picture,
      intent,
    });
  } catch (error) {
    if (error instanceof SocialAuthError && !(error instanceof GoogleAuthError)) {
      throw new GoogleAuthError(error.code, error.message);
    }
    throw error;
  }
}

export function googleAuthRedirectPath(user: SessionUser) {
  return isOnboardingComplete(user.onboarding) ? "/dashboard" : "/onboarding";
}
