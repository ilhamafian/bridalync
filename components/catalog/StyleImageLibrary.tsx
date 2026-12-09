"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import {
  IconCheck,
  IconChevronDown,
  IconPencil,
  IconPhoto,
  IconPhotoPlus,
  IconTrash,
  IconUpload,
} from "@tabler/icons-react";

import { GlassCard } from "@/components/dashboard/GlassCard";
import { ImageCropDialog } from "@/components/ImageCropDialog";
import { IconBadge, RowText } from "@/components/dashboard/settings/SettingsUi";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { StyleImageItem } from "@/schemas/styleImageSchema";
import { compressImageFile } from "@/utils/image/compressClient";

export async function uploadStyleImagesBulk(
  files: FileList | File[],
  onProgress?: (done: number, total: number) => void
): Promise<{ images: StyleImageItem[]; failedCount: number }> {
  const list = Array.from(files).filter((file) => file.type.startsWith("image/"));
  if (list.length === 0) return { images: [], failedCount: 0 };

  const uploadedUrls: string[] = [];
  let failedCount = 0;
  let done = 0;
  onProgress?.(0, list.length);

  // Upload in small parallel batches so bulk uploads feel fast without overwhelming the browser.
  const batchSize = 3;
  for (let i = 0; i < list.length; i += batchSize) {
    const batch = list.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (file) => {
        try {
          const prepared = await compressImageFile(file);
          const formData = new FormData();
          formData.append("file", prepared);
          formData.append("folder", "style-images");

          const response = await fetch("/api/upload/image", {
            method: "POST",
            body: formData,
          });
          const data = await response.json().catch(() => ({}));
          if (response.ok && typeof data.url === "string") {
            uploadedUrls.push(data.url);
          } else {
            failedCount += 1;
          }
        } catch {
          failedCount += 1;
        } finally {
          done += 1;
          onProgress?.(done, list.length);
        }
      })
    );
  }

  if (uploadedUrls.length === 0) {
    return { images: [], failedCount };
  }

  const saveRes = await fetch("/api/style-images", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ urls: uploadedUrls }),
  });
  const saveData = await saveRes.json().catch(() => ({}));
  if (!saveRes.ok || !Array.isArray(saveData.images)) {
    return { images: [], failedCount: list.length };
  }

  return { images: saveData.images as StyleImageItem[], failedCount };
}

export function StyleImageLibrary({
  images,
  usedUrls,
  hasStyles,
  termOne,
  onUploaded,
  onDeleted,
  onUpdated,
}: {
  images: StyleImageItem[];
  usedUrls: Set<string>;
  hasStyles: boolean;
  termOne: string;
  onUploaded: (added: StyleImageItem[]) => void;
  onDeleted: (id: string) => void;
  /** Cropped replacement. `previousUrl` is the library URL this photo had before. */
  onUpdated: (previousUrl: string, image: StyleImageItem) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [dragging, setDragging] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [cropTarget, setCropTarget] = useState<StyleImageItem | null>(null);
  const [cropping, setCropping] = useState(false);
  const [cropError, setCropError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  const availableCount = images.filter((img) => !usedUrls.has(img.url)).length;

  async function handleFiles(files: FileList | File[] | null) {
    if (!files || files.length === 0 || uploading) return;
    setUploading(true);
    setError(null);
    try {
      const { images: added, failedCount } = await uploadStyleImagesBulk(
        files,
        (done, total) => setProgress({ done, total })
      );
      if (added.length > 0) {
        onUploaded(added);
      }
      if (failedCount > 0) {
        setError(
          added.length > 0
            ? `${failedCount} photo${failedCount === 1 ? "" : "s"} couldn't be uploaded.`
            : "Could not upload photos. Please try again."
        );
      }
    } finally {
      setUploading(false);
      setProgress(null);
    }
  }

  async function handleEdit(img: StyleImageItem) {
    if (cropping || deletingId) return;
    setError(null);
    setCropError(null);
    try {
      const response = await fetch(img.url);
      if (!response.ok) throw new Error("Could not load photo.");
      const blob = await response.blob();
      const file = new File([blob], "style-photo.jpg", {
        type: blob.type || "image/jpeg",
      });
      setCropTarget(img);
      setCropFile(file);
    } catch {
      setError("Could not open this photo for cropping.");
    }
  }

  async function handleConfirmCrop(croppedFile: File) {
    if (!cropTarget) return;
    setCropping(true);
    setCropError(null);
    try {
      const prepared = await compressImageFile(croppedFile);
      const formData = new FormData();
      formData.append("file", prepared);
      formData.append("folder", "style-images");

      const upload = await fetch("/api/upload/image", {
        method: "POST",
        body: formData,
      });
      const uploadData = await upload.json().catch(() => ({}));
      if (!upload.ok || typeof uploadData.url !== "string") {
        setCropError(
          typeof uploadData.error === "string"
            ? uploadData.error
            : "Could not upload the cropped photo."
        );
        return;
      }

      const previousUrl = cropTarget.url;
      const response = await fetch(`/api/style-images/${cropTarget._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: uploadData.url }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.image?.url) {
        setCropError(
          typeof data.error === "string"
            ? data.error
            : "Could not save the cropped photo."
        );
        return;
      }

      onUpdated(previousUrl, data.image as StyleImageItem);
      setCropFile(null);
      setCropTarget(null);
    } catch {
      setCropError("Could not save the cropped photo.");
    } finally {
      setCropping(false);
    }
  }

  function handleCancelCrop() {
    if (cropping) return;
    setCropFile(null);
    setCropTarget(null);
    setCropError(null);
  }

  async function handleDelete(img: StyleImageItem) {
    if (deletingId) return;
    setDeletingId(img._id);
    setError(null);
    try {
      const response = await fetch(`/api/style-images/${img._id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setError(
          typeof data.error === "string"
            ? data.error
            : "Could not delete photo."
        );
        return;
      }
      onDeleted(img._id);
    } finally {
      setDeletingId(null);
    }
  }

  const fileInput = (
    <input
      ref={inputRef}
      type="file"
      multiple
      accept="image/jpeg,image/png,image/webp,image/gif"
      className="hidden"
      onChange={(event) => {
        const files = event.target.files;
        if (files) void handleFiles(files);
        event.target.value = "";
      }}
    />
  );

  // First-time empty view: prompt bulk upload before creating styles.
  if (images.length === 0 && !hasStyles) {
    return (
      <>
        {fileInput}
        <GlassCard
          className={cn(
            "flex flex-col items-center gap-4 p-6 text-center transition-colors",
            dragging && "ring-2 ring-primary"
          )}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            void handleFiles(event.dataTransfer.files);
          }}
        >
          <IconBadge icon={IconPhotoPlus} className="size-12" />
          <div className="flex max-w-sm flex-col gap-1">
            <h3 className="text-base font-semibold tracking-tight">
              Upload your {termOne} photos
            </h3>
            <p className="text-sm text-muted-foreground">
              Upload your photos in bulk first. When you create a {termOne},
              you&apos;ll pick from these photos — each photo can only be used
              once.
            </p>
          </div>
          {error ? <p className="text-xs text-destructive">{error}</p> : null}
          <Button
            type="button"
            size="lg"
            className="min-h-11"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
          >
            <IconUpload />
            {uploading && progress
              ? `Uploading ${progress.done}/${progress.total}…`
              : "Upload photos in bulk"}
          </Button>
        </GlassCard>
      </>
    );
  }

  return (
    <>
      {fileInput}
      <GlassCard
        className={cn(
          "overflow-hidden transition-colors",
          dragging && "ring-2 ring-primary"
        )}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          void handleFiles(event.dataTransfer.files);
        }}
      >
        <div className="flex items-center gap-3 py-3 pr-3 pl-4">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="flex min-w-0 flex-1 items-center gap-3 text-left"
            aria-expanded={expanded}
          >
            <IconBadge icon={IconPhoto} />
            <RowText
              title="Photo library"
              description={
                images.length === 0
                  ? "No photos uploaded yet"
                  : `${availableCount} available · ${images.length} total`
              }
            />
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
            >
              <IconUpload />
              {uploading && progress
                ? `${progress.done}/${progress.total}…`
                : "Upload"}
            </Button>
            {images.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setExpanded((prev) => !prev)}
                aria-label={expanded ? "Hide photo library" : "Show photo library"}
              >
                <IconChevronDown
                  className={cn(
                    "size-4 transition-transform duration-200",
                    expanded && "rotate-180"
                  )}
                />
              </Button>
            ) : null}
          </div>
        </div>

        {error ? (
          <p className="px-4 pb-3 text-xs text-destructive">{error}</p>
        ) : null}

        {expanded && images.length > 0 ? (
          <div className="flex flex-col gap-2.5 border-t border-white/50 p-4 dark:border-white/10">
            <p className="text-xs text-muted-foreground">
              Each photo can only be used once.
            </p>
            <div className="grid max-h-72 grid-cols-3 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-4 @2xl/catalog:grid-cols-6">
              {images.map((img) => {
                const isUsed = usedUrls.has(img.url);
                return (
                  <div
                    key={img._id}
                    className="relative aspect-square overflow-hidden rounded-lg bg-muted"
                  >
                    <Image
                      src={img.url}
                      alt="Uploaded style photo"
                      fill
                      className={cn(
                        "object-cover transition-opacity",
                        isUsed && "opacity-55"
                      )}
                      sizes="120px"
                    />
                    {isUsed ? (
                      <span className="absolute bottom-1 left-1 inline-flex items-center gap-0.5 rounded-full bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white">
                        <IconCheck className="size-3" />
                        Used
                      </span>
                    ) : null}
                    <div className="absolute top-1 right-1 flex flex-col gap-1">
                      {isUsed ? null : (
                        <Button
                          type="button"
                          variant="secondary"
                          size="icon-sm"
                          className="size-7 rounded-full bg-black/65 text-white hover:bg-black/80"
                          disabled={deletingId === img._id || cropping}
                          onClick={() => void handleDelete(img)}
                          aria-label="Delete photo"
                        >
                          <IconTrash className="size-3.5" />
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="secondary"
                        size="icon-sm"
                        className="size-7 rounded-full bg-black/65 text-white hover:bg-black/80"
                        disabled={cropping || deletingId === img._id}
                        onClick={() => void handleEdit(img)}
                        aria-label="Edit photo"
                      >
                        <IconPencil className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </GlassCard>
      <ImageCropDialog
        file={cropFile}
        title="Crop photo"
        description="Drag to reposition. The photo is cropped to a square."
        busy={cropping}
        error={cropError}
        onCancel={handleCancelCrop}
        onConfirm={handleConfirmCrop}
      />
    </>
  );
}
