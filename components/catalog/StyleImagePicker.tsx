"use client";

import Image from "next/image";
import { useState } from "react";
import { IconCheck, IconPencil, IconPhoto, IconTrash } from "@tabler/icons-react";

import { ImageCropDialog } from "@/components/ImageCropDialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import type { StyleImageItem } from "@/schemas/styleImageSchema";
import { compressImageFile } from "@/utils/image/compressClient";

type StyleImagePickerProps = {
  value: string[];
  onChange: (urls: string[]) => void;
  library: StyleImageItem[];
  /** URLs already used by another style or another variant in this style. */
  usedByOthers: Set<string>;
  max?: number;
  disabled?: boolean;
  label?: string;
};

export function StyleImagePicker({
  value,
  onChange,
  library,
  usedByOthers,
  max = 1,
  disabled = false,
  label = max > 1 ? "Photos" : "Photo",
}: StyleImagePickerProps) {
  const single = max <= 1;
  const [open, setOpen] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [cropIndex, setCropIndex] = useState<number | null>(null);
  const [cropping, setCropping] = useState(false);
  const [cropError, setCropError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedSet = new Set(value);

  async function handleEdit(index: number) {
    const url = value[index];
    if (!url || disabled || cropping) return;
    setError(null);
    setCropError(null);
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error("Could not load photo.");
      const blob = await response.blob();
      const file = new File([blob], "style-photo.jpg", {
        type: blob.type || "image/jpeg",
      });
      setCropIndex(index);
      setCropFile(file);
    } catch {
      setError("Could not open this photo for cropping.");
    }
  }

  async function handleConfirmCrop(croppedFile: File) {
    if (cropIndex === null) return;
    const previousUrl = value[cropIndex];
    if (!previousUrl) return;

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

      const libraryItem = library.find((img) => img.url === previousUrl);
      if (libraryItem) {
        const response = await fetch(`/api/style-images/${libraryItem._id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: uploadData.url }),
        });
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          setCropError(
            typeof data.error === "string"
              ? data.error
              : "Could not save the cropped photo."
          );
          return;
        }
      }

      onChange(
        value.map((url, itemIndex) =>
          itemIndex === cropIndex ? uploadData.url : url
        )
      );
      setCropFile(null);
      setCropIndex(null);
    } catch {
      setCropError("Could not save the cropped photo.");
    } finally {
      setCropping(false);
    }
  }

  function handleCancelCrop() {
    if (cropping) return;
    setCropFile(null);
    setCropIndex(null);
    setCropError(null);
  }

  function handleSelect(url: string) {
    if (usedByOthers.has(url)) return;

    if (single) {
      if (selectedSet.has(url)) {
        onChange([]);
      } else {
        onChange([url]);
        setOpen(false);
      }
      return;
    }

    if (selectedSet.has(url)) {
      onChange(value.filter((item) => item !== url));
      return;
    }

    if (value.length >= max) return;
    onChange([...value, url]);
  }

  return (
    <div className="flex flex-col gap-2">
      <Label>
        {label}
        {single ? null : (
          <span className="font-normal text-muted-foreground">
            {" "}
            ({value.length}/{max})
          </span>
        )}
      </Label>

      {!single ? (
        <div className="grid grid-cols-3 gap-2">
          {value.map((url, index) => (
            <div
              key={url}
              className="relative aspect-square overflow-hidden rounded-lg bg-muted"
            >
              <Image
                src={url}
                alt={`Photo ${index + 1}`}
                fill
                className="object-cover"
                sizes="120px"
              />
              <div className="absolute top-1 right-1 flex flex-col gap-1">
                <Button
                  type="button"
                  variant="secondary"
                  size="icon-sm"
                  className="size-7 rounded-full bg-black/65 text-white hover:bg-black/80"
                  disabled={disabled || cropping}
                  onClick={() =>
                    onChange(value.filter((_, itemIndex) => itemIndex !== index))
                  }
                  aria-label={`Remove photo ${index + 1}`}
                >
                  <IconTrash className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="icon-sm"
                  className="size-7 rounded-full bg-black/65 text-white hover:bg-black/80"
                  disabled={disabled || cropping}
                  onClick={() => void handleEdit(index)}
                  aria-label={`Edit photo ${index + 1}`}
                >
                  <IconPencil className="size-3.5" />
                </Button>
              </div>
            </div>
          ))}
          {value.length < max ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => setOpen(true)}
              className={cn(
                "flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border border-dashed bg-muted/20 px-2 text-xs text-muted-foreground transition-colors",
                "hover:bg-muted/40 disabled:pointer-events-none disabled:opacity-50"
              )}
            >
              <IconPhoto className="size-5" />
              <span>Pick photo</span>
            </button>
          ) : null}
        </div>
      ) : value[0] ? (
        <div className="flex items-center gap-3 rounded-lg border p-2">
          <div className="relative size-16 shrink-0 overflow-hidden rounded-md bg-muted">
            <Image
              src={value[0]}
              alt="Selected style photo"
              fill
              className="object-cover"
              sizes="64px"
            />
          </div>
          <div className="flex min-w-0 flex-1 flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || cropping}
              onClick={() => setOpen(true)}
            >
              <IconPhoto />
              Change
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || cropping}
              onClick={() => void handleEdit(0)}
            >
              <IconPencil />
              Crop
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled || cropping}
              onClick={() => onChange([])}
            >
              <IconTrash />
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen(true)}
          className={cn(
            "flex min-h-24 flex-col items-center justify-center gap-2 rounded-lg border border-dashed bg-muted/20 px-4 py-6 text-sm text-muted-foreground transition-colors",
            "hover:bg-muted/40 disabled:pointer-events-none disabled:opacity-50"
          )}
        >
          <IconPhoto className="size-5" />
          <span>Choose from photo library</span>
        </button>
      )}

      {error ? <p className="text-xs text-destructive">{error}</p> : null}

      <ImageCropDialog
        file={cropFile}
        title="Crop photo"
        description="Drag to reposition. The photo is cropped to a square."
        busy={cropping}
        error={cropError}
        onCancel={handleCancelCrop}
        onConfirm={handleConfirmCrop}
      />

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          contained
          overlayClassName="bg-black/10 supports-backdrop-filter:backdrop-blur-[2px]"
          className="max-h-[85dvh] overflow-y-auto rounded-t-2xl border-white/60 bg-white/80 backdrop-blur-xl dark:border-white/15 dark:bg-zinc-950/75"
        >
          <SheetHeader className="pb-2">
            <SheetTitle>{single ? "Choose a photo" : "Choose photos"}</SheetTitle>
            <SheetDescription>
              Each photo can only be used once.
            </SheetDescription>
          </SheetHeader>

          <div className="flex flex-col gap-3 px-4 pb-6">
            {library.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-10 text-center">
                <IconPhoto className="size-6 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">
                  No photos in your library yet. Upload photos in bulk on the
                  Styles tab first.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                {library.map((img) => {
                  const isSelected = selectedSet.has(img.url);
                  const isUsedElsewhere = usedByOthers.has(img.url);
                  const limitReached = !single && !isSelected && value.length >= max;
                  const isDisabled = isUsedElsewhere || limitReached;

                  return (
                    <button
                      key={img._id}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => handleSelect(img.url)}
                      className={cn(
                        "relative aspect-square overflow-hidden rounded-xl bg-muted text-left transition-all",
                        isSelected && "ring-2 ring-primary ring-offset-2 ring-offset-background",
                        isDisabled && "cursor-not-allowed opacity-45"
                      )}
                    >
                      <Image
                        src={img.url}
                        alt="Library photo"
                        fill
                        className="object-cover"
                        sizes="(max-width: 640px) 30vw, 112px"
                      />
                      {isSelected ? (
                        <span className="absolute top-1.5 right-1.5 inline-flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground shadow">
                          <IconCheck className="size-4" />
                        </span>
                      ) : isUsedElsewhere ? (
                        <span className="absolute bottom-1.5 left-1.5 rounded-full bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white">
                          Used
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {!single ? (
            <SheetFooter>
              <Button type="button" onClick={() => setOpen(false)}>
                Done ({value.length}/{max})
              </Button>
            </SheetFooter>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
