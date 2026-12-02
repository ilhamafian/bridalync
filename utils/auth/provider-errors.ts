import { BETA_NOT_ALLOWED_MESSAGE } from "@/utils/auth/signup";

const PROVIDER_ERROR_MESSAGES: Record<string, string> = {
  google_denied: "Google sign-in was cancelled.",
  google_failed: "Google sign-in failed. Try again.",
  google_config: "Google sign-in is not configured yet.",
  google_email: "Google did not provide a verified email address.",
  google_conflict: "This email is already linked to a different Google account.",
  google_signup:
    "No Bridalync account exists for this Google email. Join the waitlist and we'll reach out.",
  apple_denied: "Apple sign-in was cancelled.",
  apple_failed: "Apple sign-in failed. Try again.",
  apple_email:
    "Apple did not share an email address. In Settings, open your Apple ID, then Sign in with Apple, remove Bridalync, and try again.",
  apple_conflict: "This email is already linked to a different Apple account.",
  apple_signup:
    "No Bridalync account exists for this Apple email. Join the waitlist and we'll reach out.",
};

export function providerAuthError(code: string | null | undefined): {
  message: string;
  beta: boolean;
} | null {
  if (!code) return null;
  if (code === "google_beta" || code === "apple_beta") {
    return { message: BETA_NOT_ALLOWED_MESSAGE, beta: true };
  }
  const message = PROVIDER_ERROR_MESSAGES[code];
  if (!message) return null;
  return { message, beta: false };
}
