"use client";
import { GlassCard } from "@/components/dashboard/GlassCard";

import Image from "next/image";
import { useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { IconPencil, IconPhoto, IconPlus, IconTrash, IconX } from "@tabler/icons-react";

import { BackButton } from "@/components/dashboard/BackButton";
import { EmptyCard } from "@/components/dashboard/DashboardHome";
import { SettingsFeedback } from "@/components/dashboard/settings/SettingsUi";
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
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { DashboardReview } from "@/schemas/reviewSchema";
import { compressImageFile } from "@/utils/image/compressClient";
import {
  formatReviewEventDate,
  malaysiaDateKey,
  MANUAL_REVIEW_IMAGE_FOLDER,
  MAX_REVIEW_COMMENT_LENGTH,
  MAX_REVIEW_IMAGES,
  REVIEW_IMAGE_MAX_EDGE,
} from "@/utils/reviews";

const inputClassName = cn(
  "h-10 w-full rounded-md border border-border bg-white/60 px-3 text-sm text-foreground dark:bg-white/5",
  "placeholder:text-muted-foreground",
  "outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
);

type ReviewDraft = {
  id: string | null;
  clientName: string;
  eventDate: string;
  comment: string;
  imageUrls: string[];
};

function emptyDraft(): ReviewDraft {
  return { id: null, clientName: "", eventDate: "", comment: "", imageUrls: [] };
}

function toDateInputValue(value: Date | string | undefined): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return malaysiaDateKey(date);
}

function readError(data: unknown, fallback: string) {
  if (data && typeof data === "object" && "error" in data) {
    const error = (data as { error?: unknown }).error;
    if (typeof error === "string" && error.trim()) return error;
  }
  return fallback;
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

function DeleteReviewButton({
  review,
  deleting,
  onConfirm,
}: {
  review: DashboardReview;
  deleting: boolean;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          className="-mt-1 -mr-1 shrink-0 text-muted-foreground hover:text-destructive"
          disabled={deleting}
          aria-label={`Delete review from ${review.clientName}`}
        >
          <IconTrash />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this review?</AlertDialogTitle>
          <AlertDialogDescription>
            {review.clientName}&apos;s review will be removed from your public
            profile. This can&apos;t be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ReviewsManager({
  reviews,
  onReviewsChange,
}: {
  reviews: DashboardReview[];
  onReviewsChange: (reviews: DashboardReview[]) => void;
}) {
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [draft, setDraft] = useState<ReviewDraft>(emptyDraft);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const today = malaysiaDateKey(new Date());

  function openAdd() {
    setDraft(emptyDraft());
    setFormError(null);
    setError(null);
    setSuccess(null);
    setSheetOpen(true);
  }

  function openEdit(review: DashboardReview) {
    setDraft({
      id: review._id,
      clientName: review.clientName,
      eventDate: toDateInputValue(review.event_date),
      comment: review.comment ?? "",
      imageUrls: [...review.image_urls],
    });
    setFormError(null);
    setError(null);
    setSuccess(null);
    setSheetOpen(true);
  }

  async function handleImageUpload(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;

    const remaining = MAX_REVIEW_IMAGES - draft.imageUrls.length;
    if (remaining <= 0) {
      setFormError(`You can add up to ${MAX_REVIEW_IMAGES} photos.`);
      return;
    }

    setUploading(true);
    setFormError(null);
    try {
      const uploaded: string[] = [];
      for (const file of files.slice(0, remaining)) {
        const formData = new FormData();
        formData.append(
          "file",
          await compressImageFile(file, undefined, REVIEW_IMAGE_MAX_EDGE)
        );
        formData.append("folder", MANUAL_REVIEW_IMAGE_FOLDER);
        const response = await fetch("/api/upload/image", {
          method: "POST",
          body: formData,
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || typeof data.url !== "string") {
          setFormError(readError(data, "Could not upload photo."));
          break;
        }
        uploaded.push(data.url);
      }
      if (uploaded.length > 0) {
        setDraft((current) => ({
          ...current,
          imageUrls: [...current.imageUrls, ...uploaded].slice(0, MAX_REVIEW_IMAGES),
        }));
      }
    } catch {
      setFormError("Could not upload photo.");
    } finally {
      setUploading(false);
    }
  }

  async function handleSave() {
    const clientName = draft.clientName.trim();
    const comment = draft.comment.trim();
    if (!clientName) {
      setFormError("Client name is required.");
      return;
    }
    if (!draft.eventDate) {
      setFormError("Event date is required.");
      return;
    }
    if (draft.eventDate > today) {
      setFormError("Event date can't be in the future.");
      return;
    }
    if (!comment) {
      setFormError("Write a short review.");
      return;
    }

    setSaving(true);
    setFormError(null);
    const payload = {
      clientName,
      event_date: draft.eventDate,
      comment,
      image_urls: draft.imageUrls,
    };

    try {
      const response = await fetch(
        draft.id ? `/api/dashboard/reviews/${draft.id}` : "/api/dashboard/reviews",
        {
          method: draft.id ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.review || typeof data.review._id !== "string") {
        setFormError(readError(data, "Could not save review."));
        return;
      }

      const saved = data.review as DashboardReview;
      onReviewsChange(
        draft.id
          ? reviews.map((review) => (review._id === saved._id ? saved : review))
          : [saved, ...reviews.filter((review) => review._id !== saved._id)]
      );
      setSuccess(draft.id ? "Review updated." : "Review added.");
      setSheetOpen(false);
    } catch {
      setFormError("Something went wrong. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setError(null);
    setSuccess(null);
    setDeletingId(id);

    try {
      const response = await fetch(`/api/dashboard/reviews/${id}`, {
        method: "DELETE",
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(readError(data, "Could not delete review."));
        return;
      }

      onReviewsChange(reviews.filter((review) => review._id !== id));
      setSuccess("Review removed.");
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setDeletingId(null);
    }
  }

  const busy = saving || uploading;

  return (
    <div className="flex flex-col gap-4 px-4 md:px-8">
      <BackButton fallbackHref="/dashboard/profile" />

      <div className="flex items-start justify-between gap-3">
        <section className="min-w-0">
          <h2 className="text-xl font-semibold tracking-tight">Reviews</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            These appear on your public profile. Add reviews from past clients,
            or send a review link from Completed bookings on Home.
          </p>
        </section>
        <Button
          type="button"
          size="lg"
          className="shrink-0 rounded-full px-3"
          onClick={openAdd}
        >
          <IconPlus data-icon="inline-start" />
          Add
        </Button>
      </div>

      <SettingsFeedback error={error} success={success} />

      {reviews.length === 0 ? (
        <EmptyCard>No reviews yet.</EmptyCard>
      ) : (
        <ul className="flex flex-col gap-3">
          {reviews.map((review) => (
            <GlassCard
              as="li"
              key={review._id}
              className={cn("flex flex-col gap-3 p-4")}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-base font-semibold">
                    {review.clientName}
                  </p>
                  {review.event_date ? (
                    <p className="text-xs text-muted-foreground">
                      {formatReviewEventDate(review.event_date)}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-lg"
                    className="-mt-1 text-muted-foreground"
                    disabled={deletingId === review._id}
                    aria-label={`Edit review from ${review.clientName}`}
                    onClick={() => openEdit(review)}
                  >
                    <IconPencil />
                  </Button>
                  <DeleteReviewButton
                    review={review}
                    deleting={deletingId === review._id}
                    onConfirm={() => void handleDelete(review._id)}
                  />
                </div>
              </div>
              {review.comment ? (
                <p className="text-sm whitespace-pre-line">{review.comment}</p>
              ) : null}
              {review.image_urls.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {review.image_urls.map((url) => (
                    <div
                      key={url}
                      className="relative size-16 overflow-hidden rounded-xl bg-white/50 ring-1 ring-white/60 dark:bg-white/10 dark:ring-white/15"
                    >
                      <Image
                        src={url}
                        alt={`${review.clientName} review photo`}
                        fill
                        className="object-cover"
                        sizes="64px"
                      />
                    </div>
                  ))}
                </div>
              ) : null}
            </GlassCard>
          ))}
        </ul>
      )}

      <Sheet
        open={sheetOpen}
        onOpenChange={(open) => {
          if (!open && busy) return;
          setSheetOpen(open);
        }}
      >
        <SheetContent
          side="bottom"
          contained
          className="max-h-[85dvh] overflow-y-auto rounded-t-2xl"
        >
          <SheetHeader>
            <SheetTitle>{draft.id ? "Edit review" : "Add review"}</SheetTitle>
          </SheetHeader>

          <div className="flex flex-col gap-4 px-6">
            <Field label="Client name" htmlFor="review-client-name">
              <Input
                id="review-client-name"
                className={inputClassName}
                value={draft.clientName}
                maxLength={120}
                placeholder="Aisha"
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    clientName: event.target.value,
                  }))
                }
              />
            </Field>
            <Field label="Event date" htmlFor="review-event-date">
              <Input
                id="review-event-date"
                type="date"
                className={inputClassName}
                value={draft.eventDate}
                max={today}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    eventDate: event.target.value,
                  }))
                }
              />
            </Field>
            <Field label="Review" htmlFor="review-comment">
              <Textarea
                id="review-comment"
                className="min-h-24 bg-white/60 text-sm dark:bg-white/5"
                value={draft.comment}
                maxLength={MAX_REVIEW_COMMENT_LENGTH}
                placeholder="What they said about working with you"
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    comment: event.target.value,
                  }))
                }
              />
            </Field>
            <div className="flex flex-col gap-2">
              <Label>Photos (optional)</Label>
              {draft.imageUrls.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {draft.imageUrls.map((url) => (
                    <div
                      key={url}
                      className="relative size-16 overflow-hidden rounded-xl bg-white/50 ring-1 ring-white/60 dark:bg-white/10 dark:ring-white/15"
                    >
                      <Image
                        src={url}
                        alt=""
                        fill
                        className="object-cover"
                        sizes="64px"
                      />
                      <button
                        type="button"
                        aria-label="Remove photo"
                        disabled={busy}
                        onClick={() =>
                          setDraft((current) => ({
                            ...current,
                            imageUrls: current.imageUrls.filter((item) => item !== url),
                          }))
                        }
                        className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-white/90 text-zinc-700 shadow-sm"
                      >
                        <IconX className="size-3" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
              <Button
                type="button"
                variant="outline"
                className="w-fit"
                disabled={busy || draft.imageUrls.length >= MAX_REVIEW_IMAGES}
                onClick={() => imageInputRef.current?.click()}
              >
                <IconPhoto data-icon="inline-start" />
                {uploading
                  ? "Uploading..."
                  : `Add photos (${draft.imageUrls.length}/${MAX_REVIEW_IMAGES})`}
              </Button>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                multiple
                className="hidden"
                onChange={(event) => void handleImageUpload(event)}
              />
            </div>
            {formError ? (
              <p className="text-sm text-destructive">{formError}</p>
            ) : null}
          </div>

          <SheetFooter className="flex-row gap-2">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              disabled={busy}
              onClick={() => setSheetOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="flex-1"
              disabled={busy}
              onClick={() => void handleSave()}
            >
              {saving ? <Spinner /> : null}
              {saving ? "Saving..." : draft.id ? "Save" : "Add review"}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  );
}
