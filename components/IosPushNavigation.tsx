"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

function isNativeIosApp() {
  return (
    typeof navigator !== "undefined" &&
    navigator.userAgent.includes("BridalyncIOS")
  );
}

/** Opens the page a tapped APNs notification points to. */
export function IosPushNavigation() {
  const router = useRouter();

  useEffect(() => {
    if (!isNativeIosApp()) return;

    let remove = () => {};
    let cancelled = false;

    void import("@capacitor/push-notifications").then(
      async ({ PushNotifications }) => {
        if (cancelled) return;
        const handle = await PushNotifications.addListener(
          "pushNotificationActionPerformed",
          (action) => {
            if (action.actionId === "dismiss") return;
            const raw = action.notification.data?.url;
            const url = typeof raw === "string" ? raw : "";
            if (!url.startsWith("/") || url.startsWith("//")) return;
            if (!window.location.pathname.startsWith("/dashboard")) {
              window.location.assign(url);
              return;
            }
            router.push(url);
            router.refresh();
          }
        );
        if (cancelled) {
          await handle.remove();
          return;
        }
        remove = () => {
          void handle.remove();
        };
      }
    );

    return () => {
      cancelled = true;
      remove();
    };
  }, [router]);

  return null;
}
