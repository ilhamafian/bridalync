"use client";

import Image from "next/image";
import { MailIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState, type ComponentType } from "react";
import { createPortal } from "react-dom";

import { useLocale } from "@/components/LocaleProvider";
import { Button } from "@/components/ui/button";
import { FadeRise, ReviewSettle } from "@/components/booking/wizardMotion";
import { WizardGlass } from "@/components/booking/wizardGlass";
import { CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type { PublicReviewsState } from "@/hooks/use-public-reviews";
import type { PublicReview } from "@/schemas/reviewSchema";
import type { PublicProfile } from "@/schemas/userSchema";
import { getUserRoles, type UserRole } from "@/schemas/roleSchema";
import { formatReviewEventDate } from "@/utils/reviews";
import {
  buildWhatsAppProfileUrl,
  socialLinksWithUrls,
} from "@/utils/socialLinks";
import type { Locale } from "@/locales";

export function roleLabel(role: UserRole, t: Locale) {
  if (role === "hijabstylist") return t.hijabStylist;
  if (role === "groomstylist") return t.groomStylist;
  if (role === "hairstylist") return t.hairStylist;
  if (role === "brideassistant") return t.brideAssistant;
  return t.makeupArtist;
}

/** "Hijab Stylist & Hairstylist" in the active locale. */
export function rolesLabel(
  user: { roles?: readonly UserRole[] | null; role?: UserRole | null } | null | undefined,
  t: Locale
) {
  const roles = getUserRoles(user);
  if (roles.length === 0) return null;
  return roles.map((role) => roleLabel(role, t)).join(" & ");
}

/** Portrait fallback used until the opened photo reports its real dimensions. */
const DEFAULT_PHOTO_RATIO = 3 / 4;

function BrandIcon({
  paths,
  className,
}: {
  paths: string[];
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden
    >
      {paths.map((d) => (
        <path key={d.slice(0, 24)} d={d} />
      ))}
    </svg>
  );
}

function InstagramIcon({ className }: { className?: string }) {
  return (
    <BrandIcon
      className={className}
      paths={[
        "M7.8 2h8.4C19.4 2 22 4.6 22 7.8v8.4a5.8 5.8 0 0 1-5.8 5.8H7.8C4.6 22 2 19.4 2 16.2V7.8A5.8 5.8 0 0 1 7.8 2m-.2 2A3.6 3.6 0 0 0 4 7.6v8.8A3.6 3.6 0 0 0 7.6 20h8.8a3.6 3.6 0 0 0 3.6-3.6V7.6A3.6 3.6 0 0 0 16.4 4H7.6m9.65 1.5a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5M12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10m0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
      ]}
    />
  );
}

function TikTokIcon({ className }: { className?: string }) {
  return (
    <BrandIcon
      className={className}
      paths={[
        "M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1v-3.5a6.37 6.37 0 0 0-.79-.05A6.34 6.34 0 0 0 3.15 15.3a6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.34-6.34V8.73a8.18 8.18 0 0 0 4.76 1.52V6.84a4.84 4.84 0 0 1-1-.15Z",
      ]}
    />
  );
}

function ThreadsIcon({ className }: { className?: string }) {
  return (
    <BrandIcon
      className={className}
      paths={[
        "M12.186 24h-.007c-3.581-.024-6.334-1.205-8.184-3.509C2.35 18.44 1.5 15.586 1.472 12.01v-.017c.03-3.579.879-6.43 2.525-8.482C5.845 1.205 8.6.024 12.18 0h.014c2.746.02 5.043.725 6.826 2.098 1.677 1.29 2.858 3.13 3.509 5.467l-2.04.569c-1.104-3.96-3.898-5.984-8.304-6.015-2.91.022-5.11.936-6.54 2.717C4.307 6.504 3.616 8.914 3.589 12c.027 3.086.718 5.496 2.057 7.164 1.43 1.783 3.631 2.698 6.54 2.717 2.623-.02 4.358-.631 5.8-2.045 1.647-1.613 1.618-3.593 1.09-4.798-.31-.71-.873-1.3-1.634-1.75-.192 1.352-.622 2.446-1.284 3.272-.886 1.102-2.14 1.704-3.73 1.79-1.202.065-2.361-.218-3.259-.801-1.063-.689-1.685-1.74-1.752-2.964-.065-1.19.408-2.285 1.33-3.082.88-.76 2.119-1.207 3.583-1.291a13.853 13.853 0 0 1 3.02.142c-.126-.742-.375-1.332-.75-1.757-.513-.586-1.308-.883-2.359-.89h-.029c-.844 0-1.992.232-2.721 1.32L7.734 7.847c.98-1.454 2.568-2.256 4.478-2.256h.044c3.194.02 5.097 1.975 5.287 5.388.108.046.216.094.321.142 1.49.7 2.58 1.761 3.154 3.07.797 1.82.871 4.79-1.548 7.158-1.85 1.81-4.094 2.628-7.277 2.65Zm1.003-11.69c-.242 0-.487.007-.739.021-1.836.103-2.98.946-2.916 2.143.067 1.256 1.452 1.839 2.784 1.767 1.224-.065 2.818-.543 3.086-3.71a10.5 10.5 0 0 0-2.215-.221z",
      ]}
    />
  );
}

function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <BrandIcon
      className={className}
      paths={[
        "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.435 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413z",
      ]}
    />
  );
}

type SocialEntry = {
  key: string;
  label: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
};

function initialsFromName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function buildSocialEntries(user: PublicProfile): SocialEntry[] {
  const socialUrls = socialLinksWithUrls(user.social_links);
  const entries: SocialEntry[] = [];

  const platforms = [
    { key: "instagram", label: "Instagram", icon: InstagramIcon },
    { key: "tiktok", label: "TikTok", icon: TikTokIcon },
    { key: "threads", label: "Threads", icon: ThreadsIcon },
  ] as const;
  for (const { key, label, icon } of platforms) {
    const href = socialUrls[key];
    if (!href) continue;
    entries.push({ key, label, href, icon });
  }

  const whatsappUrl = buildWhatsAppProfileUrl(user.country_code, user.mobile);
  if (whatsappUrl && user.social_links?.show_whatsapp !== false) {
    entries.push({
      key: "whatsapp",
      label: "WhatsApp",
      href: whatsappUrl,
      icon: WhatsAppIcon,
    });
  }

  const email = user.email?.trim();
  if (email) {
    entries.push({
      key: "email",
      label: "Email",
      href: `mailto:${email}`,
      icon: MailIcon,
    });
  }

  return entries;
}

function ReviewCardSkeleton() {
  return (
    <li aria-hidden className="mb-3 min-h-0 min-w-0 break-inside-avoid">
      <WizardGlass className="flex flex-col gap-2 p-3">
        <Skeleton className="h-5 w-32 bg-zinc-900/10 dark:bg-white/15" />
        <Skeleton className="h-3 w-20 bg-zinc-900/10 dark:bg-white/15" />
        <Skeleton className="mt-1 h-4 w-full bg-zinc-900/10 dark:bg-white/15" />
        <Skeleton className="h-4 w-3/4 bg-zinc-900/10 dark:bg-white/15" />
      </WizardGlass>
    </li>
  );
}

type ClientProfileProps = {
  user: PublicProfile;
  reviews: PublicReviewsState;
  onBookNow: () => void;
  bookNowPending?: boolean;
  bookNowError?: string | null;
};

export function ClientProfile({
  user,
  reviews: reviewsState,
  onBookNow,
  bookNowPending = false,
  bookNowError = null,
}: ClientProfileProps) {
  const { items: reviews, hasMore, loading, failed, retry, sentinelRef } =
    reviewsState;
  const showSkeletons = hasMore && !failed && (loading || reviews.length === 0);
  const { t, format, intlLocale } = useLocale();
  const [selectedReview, setSelectedReview] = useState<PublicReview | null>(
    null
  );
  const [selectedImageUrl, setSelectedImageUrl] = useState<string | null>(null);
  const [imageAspectRatio, setImageAspectRatio] = useState(DEFAULT_PHOTO_RATIO);
  const [lightboxMounted, setLightboxMounted] = useState(false);
  const lightboxClosedAtRef = useRef(0);
  const displayName = user.name?.trim() || user.username || "Stylist";
  const role = rolesLabel(user, t);
  const bio = user.bio?.trim();
  const socialEntries = buildSocialEntries(user);

  useEffect(() => {
    setLightboxMounted(true);
  }, []);

  function openLightbox(url: string) {
    setImageAspectRatio(DEFAULT_PHOTO_RATIO);
    setSelectedImageUrl(url);
  }

  function closeLightbox() {
    lightboxClosedAtRef.current = Date.now();
    setSelectedImageUrl(null);
  }

  function closeReview() {
    setSelectedImageUrl(null);
    setSelectedReview(null);
  }

  /**
   * Radix falls back to a deferred `click` for outside-dismissal on touch, which
   * lands after the lightbox is already closed — hence the grace period.
   */
  function shouldKeepReviewOpen() {
    return (
      selectedImageUrl !== null ||
      Date.now() - lightboxClosedAtRef.current < 500
    );
  }

  useEffect(() => {
    if (!selectedImageUrl) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeLightbox();
      }
    }

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [selectedImageUrl]);

  return (
    <>
      <div className="relative z-10 mx-auto flex w-full max-w-md min-w-72 shrink-0 flex-col gap-10 sm:min-w-80 @4xl/client:grid @4xl/client:max-w-5xl @4xl/client:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @4xl/client:items-start @4xl/client:gap-12">
        <div className="flex flex-col items-center text-center @4xl/client:sticky @4xl/client:top-0">
          <FadeRise className="relative size-28 shrink-0 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
            {user.profile_photo_url ? (
              <Image
                src={user.profile_photo_url}
                alt={displayName}
                fill
                className="object-cover"
                sizes="112px"
                priority
              />
            ) : (
              <div className="flex size-full items-center justify-center text-2xl font-semibold text-zinc-500 dark:text-zinc-400">
                {initialsFromName(displayName)}
              </div>
            )}
          </FadeRise>

          <FadeRise delay={0.08} className="flex flex-col items-center">
            <h1 className="mt-5 max-w-full truncate text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              {displayName}
            </h1>
            {role ? (
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                {role}
              </p>
            ) : null}
            {bio ? (
              <p className="mt-3 max-w-xs whitespace-pre-line break-words text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
                {bio}
              </p>
            ) : null}
          </FadeRise>

          <FadeRise delay={0.14} className="flex w-full flex-col items-center">
            <Button
              type="button"
              size="lg"
              className="mt-6 h-11 w-full max-w-xs bg-rose-800 text-white hover:bg-rose-800/90"
              disabled={bookNowPending}
              onClick={onBookNow}
            >
              {bookNowPending ? t.loadingPackages : t.bookNow}
            </Button>
            {bookNowError ? (
              <p className="mt-3 max-w-xs text-sm text-destructive">{bookNowError}</p>
            ) : null}
          </FadeRise>

          {socialEntries.length > 0 ? (
            <FadeRise
              delay={0.2}
              className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2"
            >
              {socialEntries.map(({ key, label, href, icon: Icon }) => (
                <a
                  key={key}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm text-zinc-600 transition-colors hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                >
                  <Icon className="size-4" />
                  <span>{label}</span>
                </a>
              ))}
            </FadeRise>
          ) : null}
        </div>

        <section className="mx-auto flex w-full max-w-xs flex-col gap-4 @4xl/client:mx-0 @4xl/client:max-w-none">
          <FadeRise delay={0.1}>
            <h2 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              {t.reviews}
            </h2>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              {t.clientFeedback}
            </p>
          </FadeRise>

          {reviews.length === 0 && !hasMore && !failed ? (
            <p className="text-sm text-zinc-500 dark:text-zinc-500">
              {t.noReviews}
            </p>
          ) : (
            <ul
              className="h-fit w-full columns-1 gap-3 @6xl/client:columns-2"
              aria-busy={loading}
            >
              {reviews.map((review, index) => (
                <ReviewSettle
                  key={review._id}
                  index={index}
                  className="mb-3 break-inside-avoid"
                >
                  <button
                    type="button"
                    className="block h-fit w-full overflow-hidden rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => setSelectedReview(review)}
                  >
                    <WizardGlass className="flex h-fit flex-col gap-(--card-spacing) py-(--card-spacing) text-xs/relaxed text-card-foreground transition hover:brightness-110 [--card-spacing:--spacing(3)]">
                      <CardContent className="flex flex-col gap-2">
                        <div>
                          <p className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
                            {review.clientName}
                          </p>
                          {review.event_date ? (
                            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-500">
                              {formatReviewEventDate(review.event_date, intlLocale)}
                            </p>
                          ) : null}
                        </div>
                        {review.comment ? (
                          <p className="line-clamp-3 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                            {review.comment}
                          </p>
                        ) : null}
                        {(review.image_urls?.length ?? 0) > 0 ? (
                          <div className="no-scrollbar h-36 min-h-36 w-full min-w-0 shrink-0 overflow-x-auto overflow-y-hidden">
                            <div className="flex h-36 w-max gap-2">
                              {review.image_urls.map((url) => (
                                <Image
                                  key={url}
                                  src={url}
                                  alt={format(t.reviewPhotoAlt, {
                                    name: review.clientName,
                                  })}
                                  width={144}
                                  height={144}
                                  className="pointer-events-none h-36 w-36 shrink-0 rounded-md bg-zinc-100 object-cover dark:bg-zinc-800"
                                  sizes="144px"
                                />
                              ))}
                            </div>
                          </div>
                        ) : null}
                      </CardContent>
                    </WizardGlass>
                  </button>
                </ReviewSettle>
              ))}
              {showSkeletons ? (
                <>
                  <ReviewCardSkeleton />
                  <ReviewCardSkeleton />
                </>
              ) : null}
            </ul>
          )}

          {failed ? (
            <div className="flex items-center justify-between gap-3 text-sm text-zinc-600 dark:text-zinc-400">
              <span>{t.reviewsLoadFailed}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void retry()}
              >
                {t.tryAgain}
              </Button>
            </div>
          ) : null}

          {hasMore && !failed ? (
            <div ref={sentinelRef} aria-hidden className="h-px w-full" />
          ) : null}
        </section>
      </div>

      <Dialog
        open={selectedReview !== null}
        onOpenChange={(open) => {
          if (!open) {
            if (shouldKeepReviewOpen()) return;
            closeReview();
          }
        }}
      >
        <DialogContent
          className="max-h-[90vh] overflow-y-auto sm:max-w-lg"
          showCloseButton={false}
          onPointerDownOutside={(event) => {
            if (shouldKeepReviewOpen()) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (shouldKeepReviewOpen()) event.preventDefault();
          }}
          onEscapeKeyDown={(event) => {
            if (shouldKeepReviewOpen()) event.preventDefault();
          }}
        >
          {selectedReview ? (
            <>
              <DialogHeader className="pr-10">
                <DialogTitle className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
                  {selectedReview.clientName}
                </DialogTitle>
                {selectedReview.event_date ? (
                  <DialogDescription>
                    {formatReviewEventDate(selectedReview.event_date, intlLocale)}
                  </DialogDescription>
                ) : (
                  <DialogDescription className="sr-only">
                    {t.reviewDetails}
                  </DialogDescription>
                )}
              </DialogHeader>

              {selectedReview.comment ? (
                <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                  {selectedReview.comment}
                </p>
              ) : null}

              {(selectedReview.image_urls?.length ?? 0) > 0 ? (
                <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto overflow-y-hidden px-4">
                  {selectedReview.image_urls.map((url) => (
                    <button
                      key={url}
                      type="button"
                      className="relative h-72 w-56 shrink-0 overflow-hidden rounded-lg bg-zinc-100 outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring dark:bg-zinc-800"
                      onClick={() => openLightbox(url)}
                      aria-label={format(t.viewFullSizePhoto, {
                        name: selectedReview.clientName,
                      })}
                    >
                      <Image
                        src={url}
                        alt={format(t.reviewPhotoAlt, {
                          name: selectedReview.clientName,
                        })}
                        fill
                        className="object-cover"
                        sizes="256px"
                      />
                    </button>
                  ))}
                </div>
              ) : null}

              <DialogClose asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="absolute top-2 right-2 rounded-full bg-rose-800 text-white hover:bg-rose-800/90 hover:text-white"
                >
                  <XIcon />
                  <span className="sr-only">Close</span>
                </Button>
              </DialogClose>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {lightboxMounted && selectedImageUrl
        ? createPortal(
            <div
              className="pointer-events-auto fixed inset-0 z-100 flex cursor-zoom-out items-center justify-center bg-black/90 p-4 sm:p-8"
              role="dialog"
              aria-modal="true"
              aria-label={t.fullSizeReviewPhoto}
              onClick={closeLightbox}
            >
              <div
                className="relative cursor-default overflow-hidden rounded-2xl"
                style={{
                  width: `min(90vw, calc(80vh * ${imageAspectRatio}))`,
                  aspectRatio: imageAspectRatio,
                }}
                onClick={(event) => event.stopPropagation()}
              >
                <Image
                  src={selectedImageUrl}
                  alt={format(t.reviewPhotoAlt, {
                    name: selectedReview?.clientName ?? "",
                  })}
                  fill
                  className="object-cover"
                  sizes="90vw"
                  priority
                  onLoad={(event) => {
                    const { naturalWidth, naturalHeight } = event.currentTarget;
                    if (naturalWidth > 0 && naturalHeight > 0) {
                      setImageAspectRatio(naturalWidth / naturalHeight);
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t.closePhoto}
                  className="absolute top-2 right-2 rounded-full bg-rose-800 text-white hover:bg-rose-800/90 hover:text-white"
                  onClick={closeLightbox}
                >
                  <XIcon />
                </Button>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
