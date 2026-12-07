import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";

import {
  iosPushEndpoint,
  type ApnsEnvironment,
} from "@/utils/push/iosEndpoint";

type NativePushPlugin = {
  environment(): Promise<{ environment?: string }>;
};

const nativePush = registerPlugin<NativePushPlugin>("NativePush");

const ENDPOINT_STORAGE_KEY = "bridalync.iosPushEndpoint";
const TOKEN_TIMEOUT_MS = 15000;

export type IosPushRegistration = {
  token: string;
  environment: ApnsEnvironment;
  endpoint: string;
};

function errorCode(error: unknown) {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return "";
}

export function storedIosPushEndpoint() {
  try {
    return localStorage.getItem(ENDPOINT_STORAGE_KEY);
  } catch {
    return null;
  }
}

function rememberEndpoint(endpoint: string | null) {
  try {
    if (endpoint) localStorage.setItem(ENDPOINT_STORAGE_KEY, endpoint);
    else localStorage.removeItem(ENDPOINT_STORAGE_KEY);
  } catch {
    // Private mode can block storage. The in-memory token still works this session.
  }
}

async function readEnvironment(): Promise<ApnsEnvironment> {
  try {
    const result = await nativePush.environment();
    return result.environment === "production" ? "production" : "sandbox";
  } catch (error) {
    if (errorCode(error) === "UNIMPLEMENTED") {
      throw new Error(
        "Rebuild the iOS app in Xcode, then enable notifications again."
      );
    }
    throw error;
  }
}

/** Asks APNs for this install's device token. Call after notification permission is granted. */
export async function registerIosDeviceToken(): Promise<IosPushRegistration> {
  const environment = await readEnvironment();
  const handles: PluginListenerHandle[] = [];
  let resolveToken: (value: string) => void = () => {};
  let rejectToken: (error: Error) => void = () => {};
  const tokenPromise = new Promise<string>((resolve, reject) => {
    resolveToken = resolve;
    rejectToken = reject;
  });
  void tokenPromise.catch(() => {});
  const timer = window.setTimeout(() => {
    rejectToken(new Error("Timed out registering for notifications. Try again."));
  }, TOKEN_TIMEOUT_MS);

  try {
    handles.push(
      await PushNotifications.addListener("registration", (result) => {
        window.clearTimeout(timer);
        resolveToken(result.value);
      })
    );
    handles.push(
      await PushNotifications.addListener("registrationError", (error) => {
        window.clearTimeout(timer);
        rejectToken(
          new Error(error.error || "Could not register for notifications.")
        );
      })
    );
    await PushNotifications.register();
    const token = await tokenPromise;

    const normalized = token.trim().toLowerCase();
    if (!/^[0-9a-f]{32,}$/.test(normalized)) {
      throw new Error("Apple returned an unexpected device token.");
    }
    const endpoint = iosPushEndpoint(environment, normalized);
    rememberEndpoint(endpoint);
    return { token: normalized, environment, endpoint };
  } finally {
    window.clearTimeout(timer);
    await Promise.all(handles.map((handle) => handle.remove()));
  }
}

export async function saveIosPushRegistration(registration: IosPushRegistration) {
  const response = await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      platform: "ios",
      token: registration.token,
      environment: registration.environment,
    }),
  });

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      error?: unknown;
    } | null;
    throw new Error(
      typeof payload?.error === "string"
        ? payload.error
        : "Failed to save notification registration."
    );
  }
}

export async function enableIosPush() {
  let permission: Awaited<ReturnType<typeof PushNotifications.requestPermissions>>;
  try {
    permission = await PushNotifications.requestPermissions();
  } catch (error) {
    if (errorCode(error) === "UNIMPLEMENTED") {
      throw new Error(
        "Rebuild the iOS app in Xcode, then enable notifications again."
      );
    }
    throw error;
  }

  if (permission.receive !== "granted") {
    throw new Error(
      "Notification permission was blocked. Enable it in iOS Settings."
    );
  }

  const registration = await registerIosDeviceToken();
  await saveIosPushRegistration(registration);
  return registration;
}

/** Re-register when permission is already granted, without showing the system prompt. */
export async function refreshIosPushIfGranted(): Promise<IosPushRegistration | null> {
  const permission = await PushNotifications.checkPermissions();
  if (permission.receive !== "granted") return null;
  const registration = await registerIosDeviceToken();
  await saveIosPushRegistration(registration);
  return registration;
}

export async function disableIosPush(endpoint: string | null) {
  const target = endpoint ?? storedIosPushEndpoint();
  if (target) {
    await fetch("/api/push/subscribe", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: target }),
    });
  }
  rememberEndpoint(null);
  try {
    await PushNotifications.unregister();
  } catch {
    // The server token is already gone, so this device will not be notified.
  }
}
