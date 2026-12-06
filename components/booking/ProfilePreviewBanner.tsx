"use client";

import { ChevronLeftIcon } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/button";

/** Keep `preview=1` when a profile preview continues onto another client page. */
export function withProfilePreviewParam(path: string) {
  if (typeof window === "undefined") return path;
  if (new URLSearchParams(window.location.search).get("preview") !== "1") {
    return path;
  }

  const url = new URL(path, window.location.origin);
  url.searchParams.set("preview", "1");
  return `${url.pathname}${url.search}`;
}

export function ProfilePreviewBanner({
  preferHistory = true,
}: {
  /**
   * Profile preview uses the browser history, then the dashboard profile.
   * The booking result turns this off so Back leaves the submitted wizard
   * and returns to the profile section.
   */
  preferHistory?: boolean;
}) {
  const searchParams = useSearchParams();
  const router = useRouter();
  if (searchParams.get("preview") !== "1") return null;

  function handleBack() {
    if (preferHistory && window.history.length > 1) {
      router.back();
      return;
    }
    router.push("/dashboard/profile");
  }

  return (
    <div className="relative z-30 flex shrink-0 items-center gap-3 border-b border-zinc-900/10 bg-white/75 px-4 py-2.5 backdrop-blur-md dark:border-white/15 dark:bg-zinc-950/75">
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="shrink-0"
        onClick={handleBack}
      >
        <ChevronLeftIcon />
        Back
      </Button>
      <p className="min-w-0 flex-1 truncate text-sm text-zinc-700 dark:text-zinc-200">
        Previewing your profile
      </p>
    </div>
  );
}
