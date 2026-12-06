"use client";

import { createContext, useContext, useMemo, useState } from "react";

import {
  DEFAULT_NAVIGATION_APP,
  type NavigationApp,
} from "@/schemas/settingSchema";

type NavigationPreferenceContextValue = {
  app: NavigationApp;
  setApp: (app: NavigationApp) => void;
};

const NavigationPreferenceContext =
  createContext<NavigationPreferenceContextValue>({
    app: DEFAULT_NAVIGATION_APP,
    setApp: () => {},
  });

/** The signed-in stylist's Navigate app, kept current after Settings saves. */
export function NavigationPreferenceProvider({
  initialApp,
  children,
}: {
  initialApp: NavigationApp | null | undefined;
  children: React.ReactNode;
}) {
  const [savedApp, setSavedApp] = useState<NavigationApp | null>(null);
  const app = savedApp ?? initialApp ?? DEFAULT_NAVIGATION_APP;
  const value = useMemo(() => ({ app, setApp: setSavedApp }), [app]);
  return (
    <NavigationPreferenceContext.Provider value={value}>
      {children}
    </NavigationPreferenceContext.Provider>
  );
}

export function useNavigationPreference() {
  return useContext(NavigationPreferenceContext);
}
