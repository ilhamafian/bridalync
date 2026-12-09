"use client";

import Image from "next/image";
import { useState } from "react";
import { IconCheck, IconPhoto, IconTrash } from "@tabler/icons-react";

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

  const selectedSet = new Set(value);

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
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                className="absolute top-1 right-1 size-7 rounded-full bg-black/65 text-white hover:bg-black/80"
                disabled={disabled}
                onClick={() =>
                  onChange(value.filter((_, itemIndex) => itemIndex !== index))
                }
                aria-label={`Remove photo ${index + 1}`}
              >
                <IconTrash />
              </Button>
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
          <div className="flex min-w-0 flex-1 gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled}
              onClick={() => setOpen(true)}
            >
              <IconPhoto />
              Change
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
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
