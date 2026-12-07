"use client";

import { useEffect } from "react";

import { reconcileAppleCalendar } from "@/utils/apple/iosCalendar";
import { isIosShell } from "@/utils/auth/ios-native";

/** Keeps Apple Calendar in step while the iOS app is open. */
export function AppleCalendarSync() {
  useEffect(() => {
    if (!isIosShell()) return;

    const run = () => {
      void reconcileAppleCalendar().catch(() => {});
    };

    run();

    const onVisible = () => {
      if (document.visibilityState === "visible") run();
    };

    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return null;
}
