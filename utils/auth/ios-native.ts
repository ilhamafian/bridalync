import { Capacitor, registerPlugin } from "@capacitor/core";

import { providerAuthError } from "@/utils/auth/provider-errors";

export const GOOGLE_CALENDAR_SETTINGS_PATH =
  "/dashboard/settings/google-calendar";

type NativeAuthPlugin = {
  startWebAuth(options: { url: string }): Promise<{ url: string }>;
  signInWithApple(options: { nonce: string }): Promise<{
    identityToken: string;
    user: string;
    email?: string;
    givenName?: string;
    familyName?: string;
  }>;
};

const nativeAuthPlugin = (() => {
  const cached = (globalThis as { __bridalyncNativeAuth?: NativeAuthPlugin })
    .__bridalyncNativeAuth;
  if (cached) return cached;
  const plugin = registerPlugin<NativeAuthPlugin>("NativeAuth");
  (
    globalThis as { __bridalyncNativeAuth?: NativeAuthPlugin }
  ).__bridalyncNativeAuth = plugin;
  return plugin;
})();

export type ProviderContinueResult =
  | { status: "navigated" }
  | { status: "cancelled" }
  | { status: "redirect"; redirectTo: string }
  | { status: "calendar"; error: string | null }
  | { status: "failed"; message: string; beta?: boolean };

export function isIosShell() {
  if (typeof window === "undefined") return false;
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios") {
    return true;
  }
  return navigator.userAgent.includes("BridalyncIOS");
}

function errorCode(error: unknown) {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return "";
}

function randomNonce() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    ""
  );
}

function failed(code: string, fallback: string): ProviderContinueResult {
  const known = providerAuthError(code);
  if (known) return { status: "failed", message: known.message, beta: known.beta };
  return { status: "failed", message: fallback };
}

async function readJson(response: Response) {
  return (await response.json().catch(() => ({}))) as {
    error?: unknown;
    code?: unknown;
    redirectTo?: unknown;
    handoff?: unknown;
  };
}

function messageFrom(payload: { error?: unknown }, fallback: string) {
  return typeof payload.error === "string" && payload.error
    ? payload.error
    : fallback;
}

/**
 * Google blocks OAuth inside the iOS web view. Open it in the system sheet
 * and bring the session back with a one-time code.
 */
export async function continueWithGoogle(
  intent: "login" | "signup" | "calendar"
): Promise<ProviderContinueResult> {
  if (!isIosShell()) {
    window.location.assign(`/api/auth/google/start?intent=${intent}`);
    return { status: "navigated" };
  }

  try {
    const startUrl = new URL("/api/auth/google/start", window.location.origin);
    startUrl.searchParams.set("intent", intent);
    startUrl.searchParams.set("return", "app");

    if (intent === "calendar") {
      const prepared = await fetch("/api/auth/google/app-handoff", {
        method: "POST",
      });
      const payload = await readJson(prepared);
      if (!prepared.ok || typeof payload.handoff !== "string") {
        return {
          status: "failed",
          message: messageFrom(payload, "Could not start Google sign-in. Try again."),
        };
      }
      startUrl.searchParams.set("handoff", payload.handoff);
    }

    const result = await nativeAuthPlugin.startWebAuth({ url: startUrl.toString() });
    const callback = new URL(result.url);
    const error = callback.searchParams.get("error");
    if (error) return failed(error, "Google sign-in failed. Try again.");

    const calendarError = callback.searchParams.get("calendar_error");
    if (callback.searchParams.get("calendar") === "connected" || calendarError) {
      return { status: "calendar", error: calendarError };
    }

    const handoff = callback.searchParams.get("handoff");
    if (!handoff) {
      return { status: "failed", message: "Google sign-in failed. Try again." };
    }

    const exchange = await fetch("/api/auth/native/exchange", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: handoff }),
    });
    const payload = await readJson(exchange);
    if (!exchange.ok || typeof payload.redirectTo !== "string") {
      return {
        status: "failed",
        message: messageFrom(payload, "Google sign-in failed. Try again."),
      };
    }
    return { status: "redirect", redirectTo: payload.redirectTo };
  } catch (error) {
    if (errorCode(error) === "USER_CANCELLED" || errorCode(error) === "IN_PROGRESS") {
      return { status: "cancelled" };
    }
    if (errorCode(error) === "UNIMPLEMENTED") {
      return {
        status: "failed",
        message: "Rebuild the iOS app in Xcode, then try Google sign-in again.",
      };
    }
    return { status: "failed", message: "Google sign-in failed. Try again." };
  }
}

export async function continueWithApple(
  intent: "login" | "signup"
): Promise<ProviderContinueResult> {
  if (!isIosShell()) {
    return {
      status: "failed",
      message: "Continue with Apple is available in the iOS app.",
    };
  }

  try {
    const nonce = randomNonce();
    const credential = await nativeAuthPlugin.signInWithApple({ nonce });
    const response = await fetch("/api/auth/apple", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identityToken: credential.identityToken,
        nonce,
        intent,
        givenName: credential.givenName,
        familyName: credential.familyName,
      }),
    });
    const payload = await readJson(response);
    if (!response.ok) {
      const beta = payload.code === "BETA_NOT_ALLOWED";
      return {
        status: "failed",
        message: messageFrom(payload, "Apple sign-in failed. Try again."),
        beta,
      };
    }
    if (typeof payload.redirectTo !== "string") {
      return { status: "failed", message: "Apple sign-in failed. Try again." };
    }
    return { status: "redirect", redirectTo: payload.redirectTo };
  } catch (error) {
    if (errorCode(error) === "USER_CANCELLED" || errorCode(error) === "IN_PROGRESS") {
      return { status: "cancelled" };
    }
    if (errorCode(error) === "UNIMPLEMENTED") {
      return {
        status: "failed",
        message: "Rebuild the iOS app in Xcode, then try Apple sign-in again.",
      };
    }
    return { status: "failed", message: "Apple sign-in failed. Try again." };
  }
}
