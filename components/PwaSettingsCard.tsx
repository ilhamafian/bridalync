"use client";
import { SettingsCard } from "@/components/dashboard/GlassCard";

import { useEffect, useState } from "react";
import { IconBell, IconDeviceMobile } from "@tabler/icons-react";

import { IconBadge, RowText, SettingsFeedback, SettingsSection } from "@/components/dashboard/settings/SettingsUi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isIosShell } from "@/utils/auth/ios-native";
import {
  disableIosPush,
  enableIosPush,
  refreshIosPushIfGranted,
  storedIosPushEndpoint,
} from "@/utils/push/iosPush";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function registerServiceWorker() {
  return navigator.serviceWorker.register("/sw.js", {
    scope: "/",
    updateViaCache: "none",
  });
}

export function PwaSettingsCard() {
  const [isSupported, setIsSupported] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [nativeShell, setNativeShell] = useState(false);
  const [iosEndpoint, setIosEndpoint] = useState<string | null>(null);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [subscription, setSubscription] = useState<PushSubscription | null>(
    null
  );
  const [serverSubscribed, setServerSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      ("standalone" in navigator &&
        (navigator as Navigator & { standalone?: boolean }).standalone === true);

    const ios =
      /iPad|iPhone|iPod/.test(navigator.userAgent) &&
      !(window as Window & { MSStream?: unknown }).MSStream;

    const native = isIosShell();
    setIsStandalone(standalone);
    setIsIos(ios);
    setNativeShell(native);
    setIsSupported(
      native || ("serviceWorker" in navigator && "PushManager" in window)
    );
    if (native) setIosEndpoint(storedIosPushEndpoint());

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);

    async function hydrate() {
      try {
        if (native) {
          const registration = await refreshIosPushIfGranted();
          setIosEndpoint(registration?.endpoint ?? null);
          return;
        }

        const statusRes = await fetch("/api/push/subscribe");
        if (statusRes.ok) {
          const status = (await statusRes.json()) as {
            subscribed?: boolean;
          };
          setServerSubscribed(Boolean(status.subscribed));
        }

        if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
          return;
        }

        const registration = await registerServiceWorker();
        const existing = await registration.pushManager.getSubscription();
        setSubscription(existing);
      } catch {
        // Ignore hydration errors; UI still works for install instructions.
      }
    }

    void hydrate();

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
    };
  }, []);

  async function handleInstall() {
    setError(null);
    setMessage(null);

    if (!deferredPrompt) return;

    setBusy(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setMessage("Bridalync was added to your device.");
      }
      setDeferredPrompt(null);
    } catch {
      setError("Could not open the install prompt. Try again from your browser menu.");
    } finally {
      setBusy(false);
    }
  }

  async function handleEnableNotifications() {
    if (nativeShell) {
      await handleEnableIosNotifications();
      return;
    }
    setError(null);
    setMessage(null);
    setBusy(true);

    try {
      const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!publicKey) {
        throw new Error("Push notifications are not configured yet.");
      }

      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        throw new Error(
          "Notification permission was blocked. Enable it in your browser settings."
        );
      }

      const registration = await registerServiceWorker();
      await navigator.serviceWorker.ready;

      const existing = await registration.pushManager.getSubscription();
      const next =
        existing ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        }));

      const json = next.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error("Browser returned an incomplete push subscription.");
      }

      const response = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: json.endpoint,
          expirationTime: json.expirationTime ?? null,
          keys: {
            p256dh: json.keys.p256dh,
            auth: json.keys.auth,
          },
        }),
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Failed to save notification subscription."
        );
      }

      setSubscription(next);
      setServerSubscribed(true);
      setMessage(
        "Notifications enabled. You’ll get alerts for new and upcoming bookings."
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to enable notifications."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleEnableIosNotifications() {
    setError(null);
    setMessage(null);
    setBusy(true);

    try {
      const registration = await enableIosPush();
      setIosEndpoint(registration.endpoint);
      setServerSubscribed(true);
      setMessage(
        "Notifications enabled. You’ll get alerts for new and upcoming bookings."
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to enable notifications."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDisableNotifications() {
    if (nativeShell) {
      await handleDisableIosNotifications();
      return;
    }
    setError(null);
    setMessage(null);
    setBusy(true);

    try {
      const endpoint = subscription?.endpoint;
      if (subscription) {
        await subscription.unsubscribe();
      }

      if (endpoint) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint }),
        });
      }

      setSubscription(null);
      setServerSubscribed(false);
      setMessage("Notifications turned off on this device.");
    } catch {
      setError("Failed to turn off notifications.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDisableIosNotifications() {
    setError(null);
    setMessage(null);
    setBusy(true);

    try {
      await disableIosPush(iosEndpoint);
      setIosEndpoint(null);
      setServerSubscribed(false);
      setMessage("Notifications turned off on this device.");
    } catch {
      setError("Failed to turn off notifications.");
    } finally {
      setBusy(false);
    }
  }

  const notificationsOn = nativeShell
    ? Boolean(iosEndpoint)
    : Boolean(subscription) || serverSubscribed;

  const installDescription = nativeShell ? (
    "You're using the Bridalync iOS app."
  ) : isStandalone ? (
    "You're using the installed app."
  ) : isIos ? (
    <>
      On iPhone/iPad: tap Share, then{" "}
      <span className="font-medium text-foreground">Add to Home Screen</span>.
      Open Bridalync from the home screen icon to enable notifications.
    </>
  ) : deferredPrompt ? (
    "Install Bridalync for a full-screen app experience and more reliable notifications."
  ) : (
    "Use your browser menu to install: Chrome/Edge → Install app, or the install icon in the address bar."
  );

  const notificationsDescription =
    nativeShell || isSupported
      ? "Get notified when a client books, pays, or has a session coming up in the next 24 hours."
      : `Push notifications aren't supported in this browser.${
          isIos && !isStandalone
            ? " Install to your Home Screen first, then open the app and enable notifications."
            : ""
        }`;

  return (
    <div className="flex flex-col gap-4">
      <SettingsSection title="Install app">
        <SettingsCard >
          <div className="flex items-center gap-3">
            <IconBadge icon={IconDeviceMobile} />
            <RowText title="Bridalync app" description={installDescription} />
            <Badge
              variant={nativeShell || isStandalone ? "default" : "secondary"}
            >
              {nativeShell ? "iOS app" : isStandalone ? "Installed" : "Browser"}
            </Badge>
          </div>
          {!nativeShell && !isStandalone && deferredPrompt ? (
            <Button
              type="button"
              size="lg"
              className="min-h-11"
              onClick={handleInstall}
              disabled={busy}
            >
              {busy ? "Working…" : "Install Bridalync"}
            </Button>
          ) : null}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Booking notifications">
        <SettingsCard >
          <div className="flex items-center gap-3">
            <IconBadge icon={IconBell} />
            <RowText
              title="Push notifications"
              description={notificationsDescription}
            />
            <Badge variant={notificationsOn ? "default" : "secondary"}>
              {notificationsOn ? "On" : "Off"}
            </Badge>
          </div>
          {isSupported ? (
            <Button
              type="button"
              variant={notificationsOn ? "outline" : "default"}
              size="lg"
              className="min-h-11"
              onClick={
                notificationsOn
                  ? handleDisableNotifications
                  : handleEnableNotifications
              }
              disabled={busy}
            >
              {busy
                ? "Working…"
                : notificationsOn
                  ? "Turn off notifications"
                  : "Enable notifications"}
            </Button>
          ) : null}
        </SettingsCard>
      </SettingsSection>

      <SettingsFeedback error={error} success={message} />
    </div>
  );
}

