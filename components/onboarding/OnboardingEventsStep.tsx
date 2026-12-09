"use client";

import { useEffect, useState } from "react";
import { IconCheck, IconTrash } from "@tabler/icons-react";

import { CatalogRoleChoice } from "@/components/catalog/CatalogRoleChoice";
import type { PackageItem } from "@/components/PackagesManager";
import { Button } from "@/components/ui/button";
import { USER_ROLE_LABELS, type UserRole } from "@/schemas/roleSchema";
import { cn } from "@/lib/utils";
import { EVENT_TEMPLATES } from "@/components/catalog/EventTemplatesSheet";

type SaveRef = { current: (() => Promise<string | null>) | null };

function templatePayload(tpl: (typeof EVENT_TEMPLATES)[number], order: number, role?: UserRole) {
  return {
    name: tpl.name,
    price: 0,
    deposit: 0,
    deposit_type: "fixed" as const,
    sessions: tpl.sessions.map((sessionName, sessionIndex) => ({
      name: sessionName,
      order: sessionIndex,
    })),
    ...(tpl.dayMode ? { day_mode: tpl.dayMode } : {}),
    order,
    ...(role ? { role } : {}),
  };
}

/**
 * Onboarding events: pick prepared templates only.
 * `saveRef` adds any still-selected templates, then returns an error if none exist.
 */
export function OnboardingEventsStep({
  roles,
  saveRef,
}: {
  roles: UserRole[];
  saveRef: SaveRef;
}) {
  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [eventRole, setEventRole] = useState<UserRole | null>(
    roles.length === 1 ? roles[0]! : null
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/packages")
      .then(async (response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (cancelled || !Array.isArray(data?.packages)) return;
        setPackages(data.packages as PackageItem[]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function roleForNewEvents(): UserRole | undefined {
    if (roles.length === 1) return roles[0];
    return eventRole ?? undefined;
  }

  function alreadyAdded(name: string, role: UserRole | undefined) {
    return packages.some((pkg) => {
      if (pkg.name !== name) return false;
      if (roles.length < 2) return true;
      return pkg.role === role;
    });
  }

  function toggleKey(key: string) {
    setSelectedKeys((current) =>
      current.includes(key)
        ? current.filter((item) => item !== key)
        : [...current, key]
    );
    setError(null);
  }

  async function createSelected(current: PackageItem[]): Promise<
    { packages: PackageItem[] } | { error: string }
  > {
    const role = roleForNewEvents();
    if (roles.length > 1 && !role) {
      return { error: "Choose which role these events are for." };
    }

    const chosen = EVENT_TEMPLATES.filter(
      (tpl) => selectedKeys.includes(tpl.key) && !alreadyAdded(tpl.name, role)
    );
    if (chosen.length === 0) {
      setSelectedKeys([]);
      return { packages: current };
    }

    const created: PackageItem[] = [];
    for (const [index, tpl] of chosen.entries()) {
      const response = await fetch("/api/packages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(templatePayload(tpl, current.length + index, role)),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.package) {
        const partial = [...current, ...created];
        setPackages(partial);
        setSelectedKeys((keys) =>
          keys.filter((key) => !created.some((pkg) => {
            const tplMatch = EVENT_TEMPLATES.find((item) => item.key === key);
            return tplMatch?.name === pkg.name;
          }))
        );
        return {
          error: "Could not add every selected event. Please try again.",
        };
      }
      created.push(data.package as PackageItem);
    }

    const next = [...current, ...created].sort((a, b) => a.order - b.order);
    setPackages(next);
    setSelectedKeys([]);
    return { packages: next };
  }

  async function removePackage(id: string) {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/packages/${id}`, { method: "DELETE" });
      if (!response.ok) {
        setError("Could not remove that event.");
        return;
      }
      setPackages((current) => current.filter((pkg) => pkg._id !== id));
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    saveRef.current = async () => {
      if (saving) return "Still saving events.";
      setSaving(true);
      setError(null);
      try {
        let current = packages;
        if (selectedKeys.length > 0) {
          const result = await createSelected(current);
          if ("error" in result) return result.error;
          current = result.packages;
        }
        if (current.length === 0) return "Choose at least one event to continue.";
        return null;
      } finally {
        setSaving(false);
      }
    };
    return () => {
      saveRef.current = null;
    };
  });

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Pick from these templates. You can create your own events later in
        Settings. These start at RM0 — set prices there whenever you are ready.
      </p>

      {roles.length > 1 ? (
        <CatalogRoleChoice
          roles={roles}
          value={eventRole}
          onChange={(role) => {
            setEventRole(role);
            setError(null);
          }}
          legend="Add these events for"
        />
      ) : null}

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading events…</p>
      ) : (
        <div className="flex flex-col gap-1">
          {EVENT_TEMPLATES.map((tpl) => {
            const role = roleForNewEvents();
            const added = alreadyAdded(tpl.name, role);
            const isSelected = selectedKeys.includes(tpl.key);
            const isMulti = tpl.sessions.length > 1;
            return (
              <button
                key={tpl.key}
                type="button"
                disabled={saving || added || (roles.length > 1 && !role)}
                onClick={() => toggleKey(tpl.key)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors disabled:pointer-events-none",
                  added
                    ? "bg-white/40 text-muted-foreground"
                    : isSelected
                      ? "bg-primary/12 text-foreground"
                      : "hover:bg-white/50 dark:hover:bg-white/10"
                )}
              >
                <span
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors",
                    added || isSelected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-foreground/25 bg-transparent"
                  )}
                >
                  {added || isSelected ? <IconCheck className="size-3.5" /> : null}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium">{tpl.name}</span>
                    {added ? (
                      <span className="shrink-0 text-[11px] font-medium text-muted-foreground">
                        Added
                      </span>
                    ) : tpl.dayMode ? (
                      <span className="shrink-0 rounded-full bg-rose-800/10 px-2 py-0.5 text-[11px] font-medium text-rose-900 dark:bg-rose-400/15 dark:text-rose-300">
                        {tpl.dayMode === "same_day" ? "Same day" : "Different days"}
                      </span>
                    ) : null}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {isMulti
                      ? `${tpl.sessions.length} sessions · ${tpl.sessions.join(", ")}`
                      : "1 session"}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {packages.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">Your events</p>
          <ul className="flex flex-col gap-1">
            {packages.map((pkg) => (
              <li
                key={pkg._id}
                className="flex items-center justify-between gap-2 rounded-xl bg-white/40 px-3 py-2 text-sm"
              >
                <span className="min-w-0 truncate">
                  {pkg.name}
                  {roles.length > 1 && pkg.role
                    ? ` · ${USER_ROLE_LABELS[pkg.role]}`
                    : ""}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={saving}
                  aria-label={`Remove ${pkg.name}`}
                  onClick={() => void removePackage(pkg._id)}
                >
                  <IconTrash />
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
