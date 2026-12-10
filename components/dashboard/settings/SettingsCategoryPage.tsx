"use client";

import { Suspense, useMemo, useState } from "react";
import { usePathname } from "next/navigation";

import { BackButton } from "@/components/dashboard/BackButton";
import { BookingRequestSettings } from "@/components/dashboard/settings/BookingRequestSettings";
import { ClientInfoSettings } from "@/components/dashboard/settings/ClientInfoSettings";
import { getSettingsCategoryMeta } from "@/components/dashboard/settings/categories";
import { usePaymentMethod } from "@/components/dashboard/PaymentMethodProvider";
import { useAccountRoles, useStyleTerms } from "@/components/dashboard/StyleTermsProvider";
import { CalendarSyncSettings } from "@/components/dashboard/settings/CalendarSyncSettings";
import { DeleteAccountSettings } from "@/components/dashboard/settings/DeleteAccountSettings";
import { NavigationSettings } from "@/components/dashboard/settings/NavigationSettings";
import { ResetPasswordSettings } from "@/components/dashboard/settings/ResetPasswordSettings";
import { SettingsMenu } from "@/components/dashboard/settings/SettingsPage";
import { ThemeSettings } from "@/components/dashboard/settings/ThemeSettings";
import { PackagesManager } from "@/components/PackagesManager";
import { PwaSettingsCard } from "@/components/PwaSettingsCard";
import { SettingsManager } from "@/components/SettingsManager";
import { cn } from "@/lib/utils";
import type { UserRole } from "@/schemas/roleSchema";
import type { SchedulingMode } from "@/schemas/userSchema";
import { getTravelPricing, getUnservedRegions } from "@/utils/booking/regions";
import { getCatalogEditorTarget } from "@/utils/dashboardShell";
import type {
  DashboardData,
  SettingsCategory,
} from "@/utils/dashboardShell";

/**
 * Settings and packages state lives here for the whole session (the managers
 * don't refresh server data after saving), so both stay mounted across
 * categories and only the active one is shown.
 */
export function SettingsCategoryPage({
  category,
  scheduling = "slot",
  settings,
  packages,
  email,
  role,
  roles,
}: {
  category: SettingsCategory | null;
  scheduling?: SchedulingMode;
  settings: DashboardData["settings"];
  packages: DashboardData["packages"];
  email: string;
  role: UserRole | null;
  roles?: readonly UserRole[];
}) {
  const styleTerms = useStyleTerms();
  const accountRoles = useAccountRoles();
  const { setPaymentMethod } = usePaymentMethod();
  const [chargeBy, setChargeBy] = useState(packages.chargeBy);
  const [travel, setTravel] = useState(settings.initialSettings.travel);
  const travelKind =
    chargeBy === "package" ? getTravelPricing(travel, chargeBy).kind : "none";
  const regionPricesPerEvent = travelKind === "region_per_event";
  const hybridTravel = travelKind === "hybrid";
  const unservedRegions = useMemo(() => getUnservedRegions(travel), [travel]);
  const meta = category
    ? getSettingsCategoryMeta(category, styleTerms, roles ?? accountRoles)
    : null;
  const heading =
    meta && category === "time-slots" && scheduling !== "dynamic"
      ? {
          ...meta,
          label: "Time slots",
          description: "The times clients can book, and the morning call charge.",
        }
      : meta;
  const isPackages = category === "events";
  const isCatalogEditor = getCatalogEditorTarget(usePathname()) !== null;

  return (
    <div className="@4xl/main:grid @4xl/main:grid-cols-[22rem_minmax(0,1fr)] @4xl/main:items-start">
      <aside className="sticky top-4 hidden flex-col gap-4 pl-8 @4xl/main:flex">
        <h2 className="text-2xl font-semibold tracking-tight">Settings</h2>
        <SettingsMenu activeCategory={category} />
      </aside>
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-4 px-4 empty:hidden md:px-8">
          {isCatalogEditor ? null : (
            <div className="@4xl/main:hidden">
              <BackButton fallbackHref="/dashboard/settings" />
            </div>
          )}
          {heading && !isPackages ? (
            <section>
              <h2 className="text-xl font-semibold tracking-tight md:text-2xl">
                {heading.label}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {heading.description}
              </p>
            </section>
          ) : null}
        </div>

        <div className={cn(!isPackages && "hidden")}>
          <PackagesManager
            initialPackages={packages.initialPackages}
            initialStyles={packages.initialStyles}
            initialStyleImages={packages.initialStyleImages}
            initialAddOns={packages.initialAddOns}
            initialShowAddOnPrices={packages.showAddOnPrices}
            chargeBy={chargeBy}
            regionPricesPerEvent={regionPricesPerEvent}
            hybridTravel={hybridTravel}
            baseRegion={travel.base_region ?? null}
            unservedRegions={unservedRegions}
            styleTerms={styleTerms}
            roles={roles ?? accountRoles}
            scheduling={scheduling}
          />
        </div>

        <div className="px-4 empty:hidden md:px-8">
          <Suspense fallback={null}>
            <SettingsManager
              category={category}
              initialSettings={settings.initialSettings}
              isStripeConnected={settings.isStripeConnected}
              hasStripeAccount={settings.hasStripeAccount}
              freelancerName={settings.freelancerName}
              initialRole={role}
              initialRoles={roles}
              onChargeByChange={setChargeBy}
              onTravelChange={setTravel}
              onPaymentMethodChange={setPaymentMethod}
              scheduling={scheduling}
            />
            {category === "google-calendar" ? <CalendarSyncSettings /> : null}
          </Suspense>
          {category === "navigation" ? <NavigationSettings /> : null}
          {category === "theme" ? <ThemeSettings /> : null}
          {category === "notifications" ? <PwaSettingsCard /> : null}
          {category === "password" ? (
            <ResetPasswordSettings email={email} />
          ) : null}
          {category === "delete-account" ? <DeleteAccountSettings /> : null}
        </div>

        <div
          className={cn("px-4 md:px-8", category !== "client-info" && "hidden")}
        >
          <ClientInfoSettings
            initialClientInfo={settings.initialSettings.client_info}
          />
        </div>

        <div
          className={cn(
            "px-4 md:px-8",
            category !== "booking-requests" && "hidden"
          )}
        >
          <BookingRequestSettings
            initialEnabled={settings.initialSettings.booking_requests}
          />
        </div>
      </div>
    </div>
  );
}
