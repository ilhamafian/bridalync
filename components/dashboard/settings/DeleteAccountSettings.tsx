"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { SettingsCard } from "@/components/dashboard/GlassCard";
import { SettingsFeedback } from "@/components/dashboard/settings/SettingsUi";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { BOOKING_RECORDS_RETENTION_COPY } from "@/utils/account/retention";

const CONFIRM_TEXT = "DELETE";

const inputClassName = cn(
  "h-10 w-full rounded-md border border-border bg-white/60 px-3 text-sm text-foreground dark:bg-white/5",
  "placeholder:text-muted-foreground",
  "outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
);

export function DeleteAccountSettings() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmed = confirmation.trim() === CONFIRM_TEXT;

  async function handleDelete(event: React.MouseEvent) {
    event.preventDefault();
    if (deleting || !confirmed) return;

    setError(null);
    setDeleting(true);

    try {
      const response = await fetch("/api/account/delete", { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(
          typeof data.error === "string"
            ? data.error
            : "Could not delete your account."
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
      setDeleting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <SettingsCard>
        <p>
          Your login, profile, photos, message templates, and calendar
          connection are deleted. You are signed out, and this cannot be undone.
        </p>
        <p>{BOOKING_RECORDS_RETENTION_COPY}</p>
      </SettingsCard>

      <SettingsFeedback error={error} />

      <Button
        type="button"
        variant="destructive"
        size="lg"
        className="min-h-11 w-fit"
        onClick={() => {
          setConfirmation("");
          setError(null);
          setOpen(true);
        }}
      >
        Delete account
      </Button>

      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (deleting) return;
          setOpen(next);
          if (!next) setConfirmation("");
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your account?</AlertDialogTitle>
            <AlertDialogDescription>
              This deletes your login and profile now. {BOOKING_RECORDS_RETENTION_COPY}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="delete-account-confirm">
              Type {CONFIRM_TEXT} to confirm
            </Label>
            <Input
              id="delete-account-confirm"
              className={inputClassName}
              autoComplete="off"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              disabled={deleting}
            />
          </div>
          {error ? <p className="text-xs text-destructive">{error}</p> : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              onClick={handleDelete}
              disabled={deleting || !confirmed}
            >
              {deleting ? "Deleting…" : "Delete account"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
