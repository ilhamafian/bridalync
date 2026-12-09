"use client";
import { GlassCard, SettingsList } from "@/components/dashboard/GlassCard";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { IconChevronRight, IconLogout } from "@tabler/icons-react";

import {
  getSettingsCategoryMeta,
  SETTINGS_GROUPS,
} from "@/components/dashboard/settings/categories";
import { useAccountRoles, useStyleTerms } from "@/components/dashboard/StyleTermsProvider";
import { IconBadge, RowText, SettingsSection, settingsRowClassName } from "@/components/dashboard/settings/SettingsUi";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import type { SettingsCategory } from "@/utils/dashboardShell";

function LogoutButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLogout(event: React.MouseEvent) {
    event.preventDefault();
    if (loggingOut) return;

    setError(null);
    setLoggingOut(true);

    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(
          typeof data.error === "string" ? data.error : "Failed to log out."
        );
        return;
      }

      const redirectTo =
        typeof data.redirectTo === "string" ? data.redirectTo : "/auth";
      router.push(redirectTo);
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (loggingOut) return;
        setOpen(next);
        if (!next) setError(null);
      }}
    >
      <AlertDialogTrigger asChild>
        <GlassCard as="button"
          type="button"
          className={cn(settingsRowClassName, "overflow-hidden")}
        >
          <IconBadge icon={IconLogout} className="text-destructive" />
          <RowText title={<span className="text-destructive">Log out</span>} />
        </GlassCard>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Log out?</AlertDialogTitle>
          <AlertDialogDescription>
            You&apos;ll need to sign in again to manage your bookings.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={loggingOut}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={handleLogout}
            disabled={loggingOut}
          >
            {loggingOut ? "Logging out…" : "Log out"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * Settings categories grouped into list cards. `activeCategory` highlights the
 * open category when the menu sits beside it on wide screens.
 */
export function SettingsMenu({
  activeCategory = null,
}: {
  activeCategory?: SettingsCategory | null;
}) {
  const styleTerms = useStyleTerms();
  const accountRoles = useAccountRoles();

  return (
    <div className="flex flex-col gap-4">
      {SETTINGS_GROUPS.map((group) => (
        <SettingsSection key={group.title} title={group.title}>
          <SettingsList as="nav" aria-label={group.title} >
            {group.categories.map((category) => {
              const { label, description, icon } = getSettingsCategoryMeta(
                category,
                styleTerms,
                accountRoles
              );
              const isActive = category === activeCategory;
              return (
                <Link
                  key={category}
                  href={`/dashboard/settings/${category}`}
                  scroll={false}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    settingsRowClassName,
                    isActive && "bg-white/50 dark:bg-white/10"
                  )}
                >
                  <IconBadge icon={icon} />
                  <RowText title={label} description={description} />
                  <IconChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              );
            })}
          </SettingsList>
          {group.title === "Account" ? <LogoutButton /> : null}
        </SettingsSection>
      ))}
    </div>
  );
}

export function SettingsPage() {
  return (
    <div className="flex flex-col gap-4 px-4 md:px-8">
      <section className="pr-12 md:pr-0">
        <h2 className="text-xl font-semibold tracking-tight md:text-2xl">
          Settings
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Manage your pricing, payments and app preferences.
        </p>
      </section>

      <div className="@4xl/main:grid @4xl/main:grid-cols-[20rem_minmax(0,1fr)] @4xl/main:items-start @4xl/main:gap-8">
        <SettingsMenu />
        <GlassCard
          className={cn("sticky top-4 hidden px-6 py-16 text-center text-sm text-muted-foreground @4xl/main:block")}
        >
          Choose a setting on the left to view and edit it.
        </GlassCard>
      </div>
    </div>
  );
}
