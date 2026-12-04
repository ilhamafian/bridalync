"use client";
import { SettingsCard, SettingsList } from "@/components/dashboard/GlassCard";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import {
  IconBrandWhatsapp,
  IconBriefcase,
  IconChevronRight,
  IconMail,
  IconPhoto,
  IconStar,
  IconTrash,
  IconUpload,
} from "@tabler/icons-react";

import { emitProfilePhotoChange } from "@/components/dashboard/profilePhotoEvents";
import { ImageCropDialog } from "@/components/ImageCropDialog";
import { IconBadge, RowText, SettingsFeedback, SettingsSection, settingsRowClassName } from "@/components/dashboard/settings/SettingsUi";
import {
  DEFAULT_COUNTRY_CODE,
  PhoneNumberInput,
  isValidPhoneNumber,
} from "@/components/PhoneNumberInput";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { BIO_MAX_LENGTH } from "@/schemas/bio";
import type { UserRole } from "@/schemas/roleSchema";
import { buildProfilePreviewUrl, formatAppHost } from "@/utils/appUrl";
import { compressImageFile } from "@/utils/image/compressClient";
import { formatWhatsAppDisplay } from "@/utils/socialLinks";

export type ProfileSocialLinks = {
  instagram: string;
  tiktok: string;
  threads: string;
  /** Shown on the public profile. Default true. */
  show_instagram: boolean;
  show_tiktok: boolean;
  show_threads: boolean;
  show_whatsapp: boolean;
  show_email: boolean;
};

export type ProfileItem = {
  _id: string;
  email: string;
  name: string;
  username: string;
  mobile: string;
  country_code: string;
  role: UserRole | null;
  profile_photo_url: string;
  bio: string;
  social_links: ProfileSocialLinks;
};

const EMPTY_SOCIALS: ProfileSocialLinks = {
  instagram: "",
  tiktok: "",
  threads: "",
  show_instagram: true,
  show_tiktok: true,
  show_threads: true,
  show_whatsapp: true,
  show_email: true,
};

type SocialUrlKey = "instagram" | "tiktok" | "threads";
type SocialShowKey =
  | "show_instagram"
  | "show_tiktok"
  | "show_threads"
  | "show_whatsapp"
  | "show_email";

const inputClassName = cn(
  "h-10 w-full rounded-md border border-border bg-white/60 px-3 text-sm text-foreground dark:bg-white/5",
  "placeholder:text-muted-foreground",
  "outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
);

const roleLabel: Record<UserRole, string> = {
  hijabstylist: "Hijab stylist",
  groomstylist: "Groom stylist",
  hairstylist: "Hairstylist",
  makeupartist: "Makeup artist",
  brideassistant: "Bride assistant",
};

function Field({
  label,
  children,
  htmlFor,
  shown,
  onShownChange,
  showLabel,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  htmlFor?: string;
  shown?: boolean;
  onShownChange?: (next: boolean) => void;
  showLabel?: string;
  hint?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">{children}</div>
        {onShownChange ? (
          <Switch
            className="shrink-0"
            checked={shown !== false}
            onCheckedChange={onShownChange}
            aria-label={showLabel ?? `Show ${label} on profile`}
          />
        ) : null}
      </div>
      {hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

function normalizeUsername(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9_-]/g, "");
}

export function ProfileManager({
  initialProfile,
  appUrl,
  reviewCount,
  showWhatsAppButton,
}: {
  initialProfile: ProfileItem;
  appUrl: string | null;
  reviewCount: number;
  /** Draggable chat button on the booking wizard. Missing = shown. */
  showWhatsAppButton?: boolean;
}) {
  const router = useRouter();
  const [profile, setProfile] = useState(initialProfile);
  const [whatsAppButton, setWhatsAppButton] = useState(showWhatsAppButton !== false);
  const [savingWhatsAppButton, setSavingWhatsAppButton] = useState(false);
  const [whatsAppButtonError, setWhatsAppButtonError] = useState<string | null>(null);
  const [name, setName] = useState(initialProfile.name);
  const [username, setUsername] = useState(initialProfile.username);
  const [mobile, setMobile] = useState(initialProfile.mobile);
  const [countryCode, setCountryCode] = useState(
    initialProfile.country_code || DEFAULT_COUNTRY_CODE
  );
  const [photoUrl, setPhotoUrl] = useState(
    initialProfile.profile_photo_url || ""
  );
  const [bio, setBio] = useState(initialProfile.bio || "");
  const [socials, setSocials] = useState<ProfileSocialLinks>({
    ...EMPTY_SOCIALS,
    ...initialProfile.social_links,
  });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [cropError, setCropError] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  const busy = saving || uploading;
  const appHost = appUrl ? formatAppHost(appUrl) : "";
  const previewUrl = profile.username
    ? buildProfilePreviewUrl(`/${profile.username}`)
    : null;

  async function handleWhatsAppButtonChange(next: boolean) {
    setWhatsAppButton(next);
    setWhatsAppButtonError(null);
    setSavingWhatsAppButton(true);
    try {
      const response = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ show_whatsapp_button: next }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setWhatsAppButton(!next);
        setWhatsAppButtonError(
          typeof data.error === "string" ? data.error : "Failed to save."
        );
        return;
      }
      router.refresh();
    } catch {
      setWhatsAppButton(!next);
      setWhatsAppButtonError("Something went wrong. Please try again.");
    } finally {
      setSavingWhatsAppButton(false);
    }
  }

  function setSocialField(key: SocialUrlKey, value: string) {
    setSocials((prev) => ({ ...prev, [key]: value }));
  }

  function setSocialShown(key: SocialShowKey, value: boolean) {
    setSocials((prev) => ({ ...prev, [key]: value }));
  }

  async function persistProfilePhoto(nextUrl: string) {
    const response = await fetch("/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile_photo_url: nextUrl }),
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(
        typeof data.error === "string"
          ? data.error
          : "Could not save profile photo."
      );
    }

    const saved = data.profile as ProfileItem;
    setProfile((prev) => ({
      ...prev,
      profile_photo_url: saved.profile_photo_url || "",
    }));
    setPhotoUrl(saved.profile_photo_url || "");
    emitProfilePhotoChange(saved.profile_photo_url || "");
  }

  function handlePhotoChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setCropError(null);
    setCropFile(file);
  }

  async function handleConfirmPhotoCrop(croppedFile: File) {
    setUploading(true);
    setCropError(null);
    setError(null);
    setSuccess(null);

    try {
      const prepared = await compressImageFile(croppedFile);

      const formData = new FormData();
      formData.append("file", prepared);
      formData.append("folder", "profile-photos");

      const response = await fetch("/api/upload/image", {
        method: "POST",
        body: formData,
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setCropError(
          typeof data.error === "string"
            ? data.error
            : "Could not upload photo."
        );
        return;
      }

      if (typeof data.url !== "string") {
        setCropError("Could not upload photo.");
        return;
      }

      await persistProfilePhoto(data.url);
      setCropFile(null);
      setSuccess("Profile photo saved.");
    } catch (photoError) {
      setCropError(
        photoError instanceof Error
          ? photoError.message
          : "Could not save profile photo."
      );
    } finally {
      setUploading(false);
    }
  }

  async function handleRemovePhoto() {
    if (busy) return;

    setUploading(true);
    setError(null);
    setSuccess(null);

    try {
      await persistProfilePhoto("");
      setSuccess("Profile photo removed.");
    } catch (photoError) {
      setError(
        photoError instanceof Error
          ? photoError.message
          : "Could not remove profile photo."
      );
    } finally {
      setUploading(false);
    }
  }

  async function handleSave() {
    setError(null);
    setSuccess(null);

    if (!name.trim()) {
      setError("Name is required.");
      return;
    }

    const normalizedUsername = normalizeUsername(username);
    if (normalizedUsername.length < 3) {
      setError("Username must be at least 3 characters.");
      return;
    }

    if (!isValidPhoneNumber(mobile)) {
      setError("Enter a valid phone number.");
      return;
    }

    if (bio.trim().length > BIO_MAX_LENGTH) {
      setError(`Bio must be ${BIO_MAX_LENGTH} characters or fewer.`);
      return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          username: normalizedUsername,
          mobile: mobile.trim(),
          country_code: countryCode,
          profile_photo_url: photoUrl,
          bio: bio.trim(),
          social_links: socials,
        }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(
          typeof data.error === "string"
            ? data.error
            : "Failed to save profile."
        );
        return;
      }

      const saved = data.profile as ProfileItem;
      setProfile(saved);
      setName(saved.name);
      setUsername(saved.username);
      setMobile(saved.mobile);
      setCountryCode(saved.country_code || DEFAULT_COUNTRY_CODE);
      setPhotoUrl(saved.profile_photo_url || "");
      setBio(saved.bio || "");
      setSocials({ ...EMPTY_SOCIALS, ...saved.social_links });
      setSuccess("Profile saved.");
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 px-4 md:px-8 @4xl/main:grid @4xl/main:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @4xl/main:grid-rows-[auto_auto_auto_1fr_auto] @4xl/main:items-start @4xl/main:gap-x-8">
      <section className="pr-12 md:pr-0 @4xl/main:col-span-full @4xl/main:row-start-1">
        <h2 className="text-xl font-semibold tracking-tight md:text-2xl">
          Profile
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Update how clients find and contact you.
        </p>
      </section>

      <SettingsSection
        title="Reviews"
        className="@4xl/main:col-start-2 @4xl/main:row-start-2"
      >
        <SettingsList as="nav" aria-label="Reviews" >
          <Link
            href="/dashboard/profile/reviews"
            scroll={false}
            className={settingsRowClassName}
          >
            <IconBadge icon={IconStar} />
            <RowText
              title="View reviews"
              description={
                reviewCount === 0
                  ? "None yet. Add reviews from past clients"
                  : reviewCount === 1
                    ? "1 review on your public profile"
                    : `${reviewCount} reviews on your public profile`
              }
            />
            <IconChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </Link>
        </SettingsList>
      </SettingsSection>

      <SettingsSection
        title="Public profile"
        className="@4xl/main:col-start-1 @4xl/main:row-span-3 @4xl/main:row-start-2"
        action={
          previewUrl ? (
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="text-primary hover:bg-white/40 dark:hover:bg-white/10"
            >
              <Link href={previewUrl}>
                Preview profile
                <IconChevronRight data-icon="inline-end" />
              </Link>
            </Button>
          ) : null
        }
      >
        <SettingsCard >
          <div className="flex items-center gap-4">
            <div className="relative size-20 shrink-0 overflow-hidden rounded-full bg-white/50 ring-1 ring-white/60 dark:bg-white/10 dark:ring-white/15">
              {photoUrl ? (
                <Image
                  src={photoUrl}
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
                  disabled={busy}
                  onClick={() => photoInputRef.current?.click()}
                >
                  <IconUpload />
                  {uploading ? "Uploading…" : photoUrl ? "Replace" : "Upload"}
                </Button>
                {photoUrl ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => void handleRemovePhoto()}
                  >
                    <IconTrash />
                    Remove
                  </Button>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground">
                JPEG, PNG, WebP, or GIF. Saves automatically.
              </p>
            </div>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
              onChange={handlePhotoChange}
            />
            <ImageCropDialog
              file={cropFile}
              title="Crop profile photo"
              busy={uploading}
              error={cropError}
              onCancel={() => {
                setCropFile(null);
                setCropError(null);
              }}
              onConfirm={handleConfirmPhotoCrop}
            />
          </div>

          <Field label="Display name" htmlFor="profile-name">
            <Input
              id="profile-name"
              className={inputClassName}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Aisha Rahman"
            />
          </Field>

          <Field label="Bio" htmlFor="profile-bio">
            <Textarea
              id="profile-bio"
              className="min-h-20 bg-white/60 px-3 text-sm md:text-sm dark:bg-white/5"
              value={bio}
              onChange={(event) => setBio(event.target.value)}
              maxLength={BIO_MAX_LENGTH}
              rows={3}
              placeholder="Bridal makeup & hijab styling based in Kuala Lumpur."
            />
            <p className="flex justify-between gap-2 text-xs text-muted-foreground">
              <span>Shown under your role on your booking page.</span>
              <span className="shrink-0 tabular-nums">
                {bio.length}/{BIO_MAX_LENGTH}
              </span>
            </p>
          </Field>

          <Field label="Username" htmlFor="profile-username">
            <div
              className={cn(
                "flex h-10 w-full items-center rounded-md border border-border bg-white/60 text-sm dark:bg-white/5",
                "focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30"
              )}
            >
              <label
                htmlFor="profile-username"
                className="max-w-[60%] shrink-0 truncate pl-3 text-muted-foreground select-none"
              >
                {appHost}/
              </label>
              <input
                id="profile-username"
                className="h-full min-w-0 flex-1 bg-transparent pr-3 text-foreground outline-none placeholder:text-muted-foreground"
                value={username}
                onChange={(event) =>
                  setUsername(normalizeUsername(event.target.value))
                }
                placeholder="aisha"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Letters, numbers, hyphens, and underscores. Changing this changes
              your public profile link.
            </p>
          </Field>

          <Field label="WhatsApp number">
            <PhoneNumberInput
              countryCode={countryCode}
              mobile={mobile}
              onCountryCodeChange={setCountryCode}
              onMobileChange={setMobile}
              inputClassName={inputClassName}
              selectTriggerClassName="bg-white/60 dark:bg-white/5"
              mobileInputId="profile-mobile"
            />
          </Field>
        </SettingsCard>
        <SettingsList >
          <label className={cn(settingsRowClassName, "cursor-pointer")}>
            <IconBadge icon={IconBrandWhatsapp} />
            <RowText
              title="WhatsApp chat"
              description={
                whatsAppButton
                  ? "Shown while clients book, and on their booking page before they pay. Saves on its own."
                  : "Hidden while clients book, and on their booking page until they submit a payment. Your number still shows with your social links."
              }
            />
            <Switch
              checked={whatsAppButton}
              disabled={savingWhatsAppButton}
              onCheckedChange={(next) => void handleWhatsAppButtonChange(next)}
            />
          </label>
        </SettingsList>
        <SettingsFeedback error={whatsAppButtonError} />
      </SettingsSection>

      <SettingsSection
        title="Social links"
        className="@4xl/main:col-start-2 @4xl/main:row-start-3"
      >
        <SettingsCard >
          <Field
            label="Instagram"
            htmlFor="social-instagram"
            shown={socials.show_instagram}
            onShownChange={(next) => setSocialShown("show_instagram", next)}
          >
            <Input
              id="social-instagram"
              className={inputClassName}
              value={socials.instagram}
              onChange={(e) => setSocialField("instagram", e.target.value)}
              placeholder="@yourhandle or instagram.com/…"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          </Field>
          <Field
            label="TikTok"
            htmlFor="social-tiktok"
            shown={socials.show_tiktok}
            onShownChange={(next) => setSocialShown("show_tiktok", next)}
          >
            <Input
              id="social-tiktok"
              className={inputClassName}
              value={socials.tiktok}
              onChange={(e) => setSocialField("tiktok", e.target.value)}
              placeholder="@yourhandle or tiktok.com/@…"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          </Field>
          <Field
            label="Threads"
            htmlFor="social-threads"
            shown={socials.show_threads}
            onShownChange={(next) => setSocialShown("show_threads", next)}
          >
            <Input
              id="social-threads"
              className={inputClassName}
              value={socials.threads}
              onChange={(e) => setSocialField("threads", e.target.value)}
              placeholder="@yourhandle or threads.com/@…"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          </Field>
          <Field
            label="WhatsApp"
            shown={socials.show_whatsapp}
            onShownChange={(next) => setSocialShown("show_whatsapp", next)}
            hint="Uses your WhatsApp number above."
          >
            <Input
              className={inputClassName}
              value={formatWhatsAppDisplay(countryCode, mobile)}
              disabled
              readOnly
            />
          </Field>
          <Field
            label="Email"
            shown={socials.show_email}
            onShownChange={(next) => setSocialShown("show_email", next)}
            hint="Uses your account email. Turn off to hide it on your public profile."
          >
            <Input
              className={inputClassName}
              value={profile.email}
              disabled
              readOnly
            />
          </Field>
        </SettingsCard>
      </SettingsSection>

      <SettingsSection
        title="Account"
        className="@4xl/main:col-start-2 @4xl/main:row-start-4"
      >
        <SettingsList >
          <div className={cn(settingsRowClassName, "hover:bg-transparent dark:hover:bg-transparent")}>
            <IconBadge icon={IconMail} />
            <RowText
              title={profile.email}
              description="Used for sign-in and can't be changed here"
            />
          </div>
          {profile.role ? (
            <div className={cn(settingsRowClassName, "hover:bg-transparent dark:hover:bg-transparent")}>
              <IconBadge icon={IconBriefcase} />
              <RowText title={roleLabel[profile.role]} description="Role" />
            </div>
          ) : null}
        </SettingsList>
      </SettingsSection>

      <div className="flex flex-col gap-4 @4xl/main:col-span-full @4xl/main:row-start-5">
        <SettingsFeedback error={error} success={success} />
        <Button
          type="button"
          size="lg"
          className="min-h-11"
          onClick={handleSave}
          disabled={busy}
        >
          {saving ? "Saving…" : "Save profile"}
        </Button>
      </div>
    </div>
  );
}
