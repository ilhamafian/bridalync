"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { IconPhoto, IconTrash, IconUpload } from "@tabler/icons-react";

import { ImageCropDialog } from "@/components/ImageCropDialog";
import { Button } from "@/components/ui/button";
import { compressImageFile } from "@/utils/image/compressClient";

/** Square profile photo for the onboarding username step. Uploads immediately; the URL is saved with the step. */
export function OnboardingProfilePhoto({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (url: string) => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError(null);
    setCropFile(file);
  }

  async function handleConfirm(croppedFile: File) {
    setUploading(true);
    setError(null);
    try {
      const prepared = await compressImageFile(croppedFile);
      const formData = new FormData();
      formData.append("file", prepared);
      formData.append("folder", "profile-photos");

      const response = await fetch("/api/onboarding/upload", {
        method: "POST",
        body: formData,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.url !== "string") {
        setError(
          typeof data.error === "string" ? data.error : "Could not upload photo."
        );
        return;
      }
      onChange(data.url);
      setCropFile(null);
    } catch {
      setError("Could not upload photo.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-4">
        <div className="relative size-20 shrink-0 overflow-hidden rounded-full bg-white/50 ring-1 ring-white/60 dark:bg-white/10 dark:ring-white/15">
          {value ? (
            <Image
              src={value}
              alt="Profile photo"
              fill
              className="object-cover"
              sizes="80px"
            />
          ) : (
            <div className="flex size-full items-center justify-center text-muted-foreground">
              <IconPhoto className="size-8" />
            </div>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || uploading}
              onClick={() => inputRef.current?.click()}
            >
              <IconUpload />
              {uploading ? "Uploading…" : value ? "Replace" : "Upload"}
            </Button>
            {value ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled || uploading}
                onClick={() => onChange("")}
              >
                <IconTrash />
                Remove
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">
            Optional. Clients see this on your booking page.
          </p>
        </div>
      </div>
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="hidden"
        onChange={handleFile}
      />
      <ImageCropDialog
        file={cropFile}
        title="Crop profile photo"
        busy={uploading}
        error={error}
        onCancel={() => {
          setCropFile(null);
          setError(null);
        }}
        onConfirm={handleConfirm}
      />
    </div>
  );
}
