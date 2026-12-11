"use client";

import { BookingAddOnPicker } from "@/components/BookingAddOnPicker";
import { BookingContactForm } from "@/components/BookingContactForm";
import { isValidPhoneNumber } from "@/components/PhoneNumberInput";
import {
  BookingClientInfoForm,
  type MoodboardPhoto,
} from "@/components/booking/BookingClientInfoForm";
import { BookingReviewDetails } from "@/components/booking/BookingReviewDetails";
import { isClientInfoComplete } from "@/utils/booking/clientInfo";
import { BookingQuotation } from "@/components/BookingQuotation";
import { MAX_BOOKING_PAX } from "@/schemas/bookingSchema";
import {
  BookingPackagePicker,
  type PackageOption,
} from "@/components/BookingPackagePicker";
import { BookingSessionList } from "@/components/BookingSessionList";
import { BookingStylePicker } from "@/components/BookingStylePicker";
import { ClientProfile, roleLabel, rolesLabel } from "@/components/booking/ClientProfile";
import { BookingStepBar } from "@/components/booking/BookingStepBar";
import { StepSettle } from "@/components/booking/wizardMotion";
import { BookingSummaryPanel } from "@/components/booking/BookingSummaryPanel";
import {
  ProfilePreviewBanner,
  withProfilePreviewParam,
} from "@/components/booking/ProfilePreviewBanner";
import { usePublicReviews } from "@/hooks/use-public-reviews";
import { ManualPaymentStep } from "@/components/booking/ManualPaymentStep";
import { BookingLoadingState } from "@/components/booking/BookingLoadingState";
import Preloader from "@/components/preloader";
import { AnimatedFlow } from "@/components/animated-flow";
import { LanguageSelector } from "@/components/LanguageSelector";
import { useLocale } from "@/components/LocaleProvider";
import { SessionLocationPicker } from "@/components/SessionLocationPicker";
import { TextGenerateEffect } from "@/components/text-generate-effect";
import type { Locale } from "@/locales";
import {
  Stepper,
  StepperIndicator,
  StepperItem,
  StepperNav,
  StepperTitle,
  StepperTrigger,
} from "@/components/reui/stepper";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Calendar } from "@/components/ui/calendar";
import { CardContent, CardFooter } from "@/components/ui/card";
import {
  WizardChoice,
  WizardGlass,
  wizardCardClassName,
} from "@/components/booking/wizardGlass";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  applyPaymentOption,
  applyPaymentProcessingFee,
  applyPaxToPricedItems,
  calculateBookingQuotation,
  formatRm,
  requiresFullPayment,
  resolveDepositRm,
  withClientFeesRm,
} from "@/utils/booking/pricing";
import {
  getMorningCallCharge,
  showsMorningCallPrice,
} from "@/utils/booking/morningCall";
import { showsTravelFee } from "@/utils/booking/travelFee";
import { getDistanceRates } from "@/utils/booking/travel";
import {
  getStyleExtraRm,
  hasStyleExtras,
  requiresEventStyleChoice,
  styleExtraLabel,
} from "@/utils/booking/styleExtras";
import {
  isSlotTaken,
  normalizeSessionDate,
  timeSlotsMatch,
  toDateKey,
  type PublicBookedSlot,
} from "@/utils/booking/availability";
import {
  getEventDayMode,
  getEventSessions,
  isDateAllowedForEvent,
} from "@/utils/booking/events";
import {
  buildBlockedDateSet,
  isDateBlocked,
} from "@/utils/booking/blockedDates";
import {
  getEffectiveBookingUntil,
  isPastBookingWindow,
} from "@/utils/booking/bookingWindow";
import {
  buildHotDatePriceMap,
  getEventHotDatePrice,
  getStyleHotDatePrice,
  resolveEffectivePrice,
  type HotDateLookup,
} from "@/utils/booking/hotDates";
import type { AddOn } from "@/schemas/addOnSchema";
import type { Address } from "@/schemas/addressSchema";
import type {
  DepositType,
  PackageDayMode,
  PackageSession,
  PackageWalkInMode,
} from "@/schemas/packageSchema";
import { Client } from "@/schemas/clientSchema";
import type { SessionForm } from "@/schemas/sessionSchema";
import type {
  PublicSetting,
  RegionPrices,
  TimeSlot,
} from "@/schemas/settingSchema";
import type { SchedulingMode } from "@/schemas/userSchema";
import {
  useOutOfStateVenues,
  useRegionQuote,
  useUnservedVenues,
  useVenueRegions,
  venueKey,
} from "@/hooks/use-venue-regions";
import {
  hybridQuotationParts,
  quoteHybridEvent,
} from "@/utils/booking/hybridTravel";
import {
  getRegionEventPrice,
  getRegionLabel,
  getTravelPricing,
  getUnservedRegions,
} from "@/utils/booking/regions";
import { toManualTransferDetails } from "@/schemas/settingSchema";
import {
  ChevronLeftIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  Loader2Icon,
  MinusIcon,
  PlusIcon,
} from "lucide-react";
import { useParams, useSearchParams } from "next/navigation";
import {
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  getUserRoles,
  matchesServiceRole,
  type UserRole,
} from "@/schemas/roleSchema";
import type { PublicProfile } from "@/schemas/userSchema";
import { usesLooks as roleUsesLooks } from "@/utils/styleTerms";
import { buildWhatsAppProfileUrl } from "@/utils/socialLinks";

type BookingStep =
  | "intro"
  | "service"
  | "name"
  | "events"
  | "datetime"
  | "style"
  | "addons"
  | "details"
  | "review"
  | "t&c"
  | "payment";

const BASE_STEP_ORDER: BookingStep[] = [
  "intro",
  "service",
  "name",
  "events",
  "datetime",
  "style",
  "addons",
  "details",
  "review",
  "t&c",
  "payment",
];

/** Placeholder key for the session currently being scheduled (not yet in `sessions`). */
const DRAFT_SESSION_KEY = "__draft__";

function buildStepOrder(
  hasStyles: boolean,
  hasAddOns: boolean,
  requestMode: boolean,
  chooseService: boolean
): BookingStep[] {
  return BASE_STEP_ORDER.filter((step) => {
    if (step === "service" && !chooseService) return false;
    if (step === "style" && !hasStyles) return false;
    if (step === "addons" && !hasAddOns) return false;
    if (step === "payment" && requestMode) return false;
    return true;
  });
}

const PROGRESS_STEPS = [
  { key: "name", titleKey: "stepName" },
  { key: "events", titleKey: "stepEvent" },
  { key: "datetime", titleKey: "stepDate" },
  { key: "style", titleKey: "stepStyle" },
  { key: "payment", titleKey: "stepPayment" },
] as const satisfies readonly { key: string; titleKey: keyof Locale }[];

type ProgressStepKey = (typeof PROGRESS_STEPS)[number]["key"];

function bookingStepToProgressKey(step: BookingStep): ProgressStepKey {
  switch (step) {
    case "service":
    case "intro":
    case "name":
      return "name";
    case "events":
      return "events";
    case "datetime":
      return "datetime";
    case "style":
      return "style";
    default:
      return "payment";
  }
}

function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.435 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413z" />
    </svg>
  );
}

const WA_FAB_STORAGE_KEY = "bridalync-wa-fab-position";
const WA_FAB_SIZE = 48;
const WA_FAB_DRAG_THRESHOLD = 6;

type FabPosition = { x: number; y: number };

function clampScrollTop(el: Element, desired: number) {
  const max = Math.max(0, el.scrollHeight - el.clientHeight);
  return clamp(desired, 0, max);
}

function isTouchLikePointer(pointerType: string) {
  if (pointerType !== "mouse") return true;
  // The iOS simulator delivers some clicks as mouse events on a coarse screen.
  return window.matchMedia("(pointer: coarse)").matches;
}

function timeInputFromTarget(target: EventTarget | null): HTMLInputElement | null {
  if (!(target instanceof Element)) return null;
  const input = target.closest("input");
  if (input instanceof HTMLInputElement && input.type === "time") return input;
  const label = target.closest("label");
  if (!(label instanceof HTMLLabelElement) || !label.htmlFor) return null;
  const labeled = document.getElementById(label.htmlFor);
  if (labeled instanceof HTMLInputElement && labeled.type === "time") {
    return labeled;
  }
  return null;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function readSavedFabPosition(): FabPosition | null {
  try {
    const raw = localStorage.getItem(WA_FAB_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FabPosition>;
    if (typeof parsed.x === "number" && typeof parsed.y === "number") {
      return { x: parsed.x, y: parsed.y };
    }
  } catch {
    // Ignore invalid stored positions.
  }
  return null;
}

function saveFabPosition(position: FabPosition) {
  try {
    localStorage.setItem(WA_FAB_STORAGE_KEY, JSON.stringify(position));
  } catch {
    // Ignore storage failures (private mode, quota, etc).
  }
}

function DraggableWhatsAppButton({
  href,
  name,
  role,
}: {
  href: string;
  name: string;
  role: string;
}) {
  const { t, format } = useLocale();
  const linkRef = useRef<HTMLButtonElement>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [position, setPosition] = useState<FabPosition | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const positionRef = useRef<FabPosition | null>(null);
  const suppressClickRef = useRef(false);
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const saved = readSavedFabPosition();
    if (!saved) return;

    const parent = linkRef.current?.offsetParent as HTMLElement | null;
    const width = parent?.clientWidth ?? window.innerWidth;
    const height = parent?.clientHeight ?? window.innerHeight;
    const next = {
      x: clamp(saved.x, 0, Math.max(0, width - WA_FAB_SIZE)),
      y: clamp(saved.y, 0, Math.max(0, height - WA_FAB_SIZE)),
    };
    positionRef.current = next;
    setPosition(next);
  }, []);

  useEffect(() => {
    function keepInBounds() {
      setPosition((current) => {
        if (!current) return current;
        const parent = linkRef.current?.offsetParent as HTMLElement | null;
        const width = parent?.clientWidth ?? window.innerWidth;
        const height = parent?.clientHeight ?? window.innerHeight;
        const next = {
          x: clamp(current.x, 0, Math.max(0, width - WA_FAB_SIZE)),
          y: clamp(current.y, 0, Math.max(0, height - WA_FAB_SIZE)),
        };
        if (next.x === current.x && next.y === current.y) return current;
        positionRef.current = next;
        saveFabPosition(next);
        return next;
      });
    }

    window.addEventListener("resize", keepInBounds);
    return () => window.removeEventListener("resize", keepInBounds);
  }, []);

  function measureCurrentPosition(): FabPosition {
    const el = linkRef.current;
    const parent = el?.offsetParent as HTMLElement | null;
    if (!el || !parent) {
      return { x: 16, y: 16 };
    }
    const parentRect = parent.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    return {
      x: rect.left - parentRect.left,
      y: rect.top - parentRect.top,
    };
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    const el = linkRef.current;
    if (!el) return;

    const origin = position ?? measureCurrentPosition();
    if (!position) {
      positionRef.current = origin;
      setPosition(origin);
    }

    dragRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: origin.x,
      originY: origin.y,
      moved: false,
    };
    suppressClickRef.current = false;
    el.setPointerCapture(event.pointerId);
    setIsDragging(true);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const dx = event.clientX - drag.startClientX;
    const dy = event.clientY - drag.startClientY;
    if (
      Math.abs(dx) > WA_FAB_DRAG_THRESHOLD ||
      Math.abs(dy) > WA_FAB_DRAG_THRESHOLD
    ) {
      drag.moved = true;
    }

    const parent = linkRef.current?.offsetParent as HTMLElement | null;
    const width = parent?.clientWidth ?? window.innerWidth;
    const height = parent?.clientHeight ?? window.innerHeight;

    const next = {
      x: clamp(drag.originX + dx, 0, Math.max(0, width - WA_FAB_SIZE)),
      y: clamp(drag.originY + dy, 0, Math.max(0, height - WA_FAB_SIZE)),
    };
    positionRef.current = next;
    setPosition(next);
  }

  function endDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    if (drag.moved) {
      suppressClickRef.current = true;
    }

    dragRef.current = null;
    setIsDragging(false);

    try {
      linkRef.current?.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer may already be released.
    }

    if (positionRef.current) {
      saveFabPosition(positionRef.current);
    }
  }

  function handleClick() {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    setConfirmOpen(true);
  }

  return (
    <>
      <button
        type="button"
        ref={linkRef}
        aria-label={t.chatOnWhatsApp}
        title={t.dragToChat}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClick={handleClick}
        style={
          position
            ? { left: position.x, top: position.y, right: "auto", bottom: "auto" }
            : undefined
        }
        className={cn(
          "absolute z-20 flex size-12 touch-none items-center justify-center rounded-full border border-zinc-900/10 bg-white/40 text-rose-900 shadow-md backdrop-blur-sm select-none hover:bg-white/55 hover:text-rose-900 hover:shadow-lg dark:border-white/20 dark:bg-white/10 dark:text-rose-400 dark:hover:bg-white/15 dark:hover:text-rose-300",
          position ? null : "right-4 bottom-[22%]",
          isDragging
            ? "cursor-grabbing transition-none"
            : "cursor-grab transition-colors active:scale-95"
        )}
      >
        <WhatsAppIcon className="pointer-events-none size-6" />
      </button>
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.whatsappBusyTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {format(t.whatsappBusyBody, { role: role.toLowerCase() })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.whatsappBusyDismiss}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                window.open(href, "_blank", "noopener,noreferrer");
              }}
            >
              {format(t.whatsapp, { name })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

type ClientPackage = {
  _id?: unknown;
  name: string;
  description?: string;
  price?: number;
  deposit?: number;
  deposit_type?: DepositType;
  region_prices?: RegionPrices;
  sessions?: PackageSession[];
  day_mode?: PackageDayMode;
  walk_in_mode?: PackageWalkInMode;
  order: number;
  role?: UserRole;
};

type StyleVariant = {
  name: string;
  order: number;
  price: number;
  deposit: number;
  deposit_type?: DepositType;
  event_extra_price?: number;
  duration_minutes?: number;
  /** Styles have at most one; makeup artists' looks up to five. */
  image_urls: string[];
};

type ClientStyleCategory = {
  _id?: unknown;
  name: string;
  order: number;
  role?: UserRole;
  kind?: "style" | "look";
  variants: StyleVariant[];
};

type SelectedStyleForBooking = {
  id: string;
  name: string;
  price: number;
  deposit: number;
  depositType?: DepositType;
  /** Charging by event: added on top of the event price. */
  extraRm: number;
  durationMinutes?: number;
  categoryName: string;
};

type CatalogAddOn = AddOn & { _id?: unknown };

const EMPTY_CONTACT: Client = {
  name: "",
  mobile: "",
  country_code: "+60",
  email: "",
};

type LocationCoordinates = Address["location"];

type TravelDistanceResponse = {
  distanceKm: number;
};

type SessionRoadDistance = {
  requestKey: string;
  status: "loading" | "ready" | "error";
  distanceKm?: number;
};

function buildLocationKey(location: LocationCoordinates): string {
  return `${location.lat.toFixed(6)},${location.lng.toFixed(6)}`;
}

function buildTravelDistanceRequestKey(
  origin: LocationCoordinates,
  destination: LocationCoordinates
): string {
  return `${buildLocationKey(origin)}->${buildLocationKey(destination)}`;
}

function formatRoadDistance(distanceKm: number): string {
  return distanceKm.toFixed(distanceKm >= 10 ? 1 : 2);
}

function getErrorMessage(payload: unknown, fallback: string) {
  if (
    payload &&
    typeof payload === "object" &&
    "error" in payload &&
    typeof payload.error === "string"
  ) {
    return payload.error;
  }

  return fallback;
}

async function requestTravelDistance(
  origin: LocationCoordinates,
  destination: LocationCoordinates,
  signal: AbortSignal
): Promise<TravelDistanceResponse> {
  const response = await fetch("/api/travel-distance", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ origin, destination }),
    signal,
  });

  const payload = (await response.json()) as {
    distanceKm?: unknown;
    error?: unknown;
  };

  // Only ever logged — the UI shows a translated "unavailable" message instead.
  if (!response.ok || typeof payload.distanceKm !== "number") {
    throw new Error(
      typeof payload.error === "string"
        ? payload.error
        : "Travel distance request failed."
    );
  }

  return { distanceKm: payload.distanceKm };
}

function normalizePackageId(id: unknown): string {
  if (typeof id === "string") return id;
  if (
    id &&
    typeof id === "object" &&
    "$oid" in id &&
    typeof (id as { $oid: unknown }).$oid === "string"
  ) {
    return (id as { $oid: string }).$oid;
  }
  return "";
}

function sortPackages(packages: ClientPackage[]): ClientPackage[] {
  return [...packages].sort((a, b) => a.order - b.order);
}

function buildStyleVariantId(styleDocId: string, variantOrder: number): string {
  return `${styleDocId}:${variantOrder}`;
}

function toPackageOptions(packages: ClientPackage[]): PackageOption[] {
  return sortPackages(packages)
    .map((pkg) => ({
      id: normalizePackageId(pkg._id),
      name: pkg.name,
      description: pkg.description?.trim() || undefined,
      dayMode:
        getEventSessions(pkg).length > 1 ? getEventDayMode(pkg) : undefined,
    }))
    .filter((pkg) => pkg.id.length > 0);
}

function resolveStyleVariant(
  variantId: string,
  styleCategories: ClientStyleCategory[]
): SelectedStyleForBooking | null {
  const separatorIndex = variantId.lastIndexOf(":");
  if (separatorIndex === -1) return null;

  const styleDocId = variantId.slice(0, separatorIndex);
  const variantOrder = Number.parseInt(variantId.slice(separatorIndex + 1), 10);
  if (!styleDocId || Number.isNaN(variantOrder)) return null;

  const category = styleCategories.find(
    (style) => normalizePackageId(style._id) === styleDocId
  );
  if (!category) return null;

  const variant = category.variants.find((item) => item.order === variantOrder);
  if (!variant) return null;

  return {
    id: variantId,
    name: variant.name,
    price: variant.price,
    deposit: variant.deposit,
    depositType: variant.deposit_type,
    extraRm: getStyleExtraRm(variant),
    durationMinutes: variant.duration_minutes,
    categoryName: category.name,
  };
}

function formatTimeSlot(slot: TimeSlot): string {
  return `${slot.startTime} – ${slot.endTime}`;
}

function ClientPageLanguageSelector() {
  const searchParams = useSearchParams();
  const isPreview = searchParams.get("preview") === "1";

  return (
    <div
      className={cn(
        "pointer-events-none fixed right-6 z-50",
        isPreview
          ? "top-[calc(4rem+env(safe-area-inset-top,0px))]"
          : "top-[calc(1rem+env(safe-area-inset-top,0px))]"
      )}
    >
      <div className="pointer-events-auto">
        <LanguageSelector />
      </div>
    </div>
  );
}

export default function ClientPage() {
  const params = useParams();
  const { t, format, locale, dateFnsLocale } = useLocale();
  const client = params.client as string;
  const [loading, setLoading] = useState(true);
  const [introHold, setIntroHold] = useState(true);
  const [step, setStep] = useState<BookingStep>("intro");
  const [clientPackages, setClientPackages] = useState<ClientPackage[]>([]);
  const [styles, setStyles] = useState<ClientStyleCategory[]>([]);
  const [addOns, setAddOns] = useState<AddOn[]>([]);
  const [settings, setSettings] = useState<PublicSetting | null>(null);
  const [bookedSlots, setBookedSlots] = useState<PublicBookedSlot[]>([]);
  const [hotDates, setHotDates] = useState<HotDateLookup[]>([]);
  const [blockedDates, setBlockedDates] = useState<string[]>([]);
  const [selectedPackageId, setSelectedPackageId] = useState<string | null>(
    null
  );
  const [selectedService, setSelectedService] = useState<UserRole | null>(null);
  const [user, setUser] = useState<PublicProfile | null>(null);
  const [bookNowPending, setBookNowPending] = useState(false);
  const [bookNowError, setBookNowError] = useState<string | null>(null);
  const stepScrollRef = useRef<HTMLDivElement>(null);
  /** Scroll position at touch-down, so a tap can undo iOS's focus scroll. */
  const tapScrollLockRef = useRef<{
    top: number;
    docTop: number;
    y: number;
    skip: boolean;
    timeInput: HTMLInputElement | null;
  } | null>(null);
  const scrollRestoreTokenRef = useRef(0);
  const releaseScrollPinRef = useRef<(() => void) | null>(null);
  /** Kept while a time field is open, so changing the time cannot scroll. */
  const timeScrollLockRef = useRef<{ top: number; docTop: number } | null>(
    null
  );
  /** After adding a session, scroll the date step back to the top. */
  const scrollDatetimeAfterAddRef = useRef(false);
  const stepDirectionRef = useRef<1 | -1>(1);
  const [stepsScrolled, setStepsScrolled] = useState(false);
  const catalogLoadedRef = useRef(false);
  const publicReviews = usePublicReviews(client, stepScrollRef);
  const [sessions, setSessions] = useState<SessionForm[]>([]);
  const [sameLocationForAll, setSameLocationForAll] = useState(true);
  const [draftWalkIn, setDraftWalkIn] = useState(false);
  const [draftLocation, setDraftLocation] = useState<Address | null>(null);
  const pendingDatetimeActionRef = useRef<"add" | "next" | null>(null);
  const [sessionRoadDistances, setSessionRoadDistances] = useState<
    Record<string, SessionRoadDistance>
  >({});
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(undefined);
  const [readyByOptions, setReadyByOptions] = useState<
    Array<{
      time: string;
      startTime: string;
      available: boolean;
      travel: "ok" | "tight" | "unknown";
    }>
  >([]);
  const [readyByLoading, setReadyByLoading] = useState(false);
  const [advancingStep, setAdvancingStep] = useState(false);
  const [readyByOpen, setReadyByOpen] = useState(false);
  const [scheduleNotice, setScheduleNotice] = useState<string | null>(null);
  const [readyBy, setReadyBy] = useState("");
  const [scheduling, setScheduling] = useState<SchedulingMode>("slot");
  const [pickedSlot, setPickedSlot] = useState<TimeSlot | null>(null);
  const slotMode = scheduling !== "dynamic";
  const chosenReadyBy = readyByOptions.find(
    (option) => option.available && option.time === readyBy
  );
  const selectedTimeSlot = slotMode
    ? pickedSlot
    : chosenReadyBy
      ? { startTime: chosenReadyBy.startTime, endTime: chosenReadyBy.time }
      : null;
  const [contact, setContact] = useState<Client>(EMPTY_CONTACT);
  const [pax, setPax] = useState(1);
  const [party, setParty] = useState<
    Array<{
      name: string;
      instagram: string;
      answers: Record<string, string>;
      moodboard: MoodboardPhoto[];
    }>
  >([{ name: "", instagram: "", answers: {}, moodboard: [] }]);
  const [styleCategoryBySessionKey, setStyleCategoryBySessionKey] = useState<
    Record<string, string | null>
  >({});
  const [styleVariantBySessionKey, setStyleVariantBySessionKey] = useState<
    Record<string, string | null>
  >({});
  /** The style/look step picks for one session at a time. */
  const [styleSessionIndex, setStyleSessionIndex] = useState(0);

  useLayoutEffect(() => {
    scrollRestoreTokenRef.current += 1;
    releaseScrollPinRef.current?.();
    timeScrollLockRef.current = null;
    stepScrollRef.current?.scrollTo({ top: 0 });
    setStepsScrolled(false);
  }, [step]);

  useEffect(() => {
    if (!scrollDatetimeAfterAddRef.current) return;
    scrollDatetimeAfterAddRef.current = false;
    const scroller = stepScrollRef.current;
    if (!scroller) return;
    timeScrollLockRef.current = null;
    releaseScrollPinRef.current?.();
    scroller.scrollTo({ top: 0, behavior: "smooth" });
  }, [sessions.length]);

  // Setting the ready-by time rewrites a focused input, and iOS scrolls that
  // input into view. Put the wizard back before the browser paints.
  useLayoutEffect(() => {
    const lock = timeScrollLockRef.current;
    const scroller = stepScrollRef.current;
    if (!lock || !scroller) return;
    const nextTop = clampScrollTop(scroller, lock.top);
    if (scroller.scrollTop !== nextTop) scroller.scrollTop = nextTop;
    const doc = document.scrollingElement;
    if (!doc) return;
    const nextDoc = clampScrollTop(doc, lock.docTop);
    if (doc.scrollTop !== nextDoc) doc.scrollTop = nextDoc;
  }, [readyBy]);

  useEffect(() => {
    const el = stepScrollRef.current;
    if (!el) return;
    const onScroll = () => {
      const top = el.scrollTop;
      setStepsScrolled((prev) => {
        const next = prev ? top > 8 : top > 32;
        return next === prev ? prev : next;
      });
    };
    // Tapping a button focuses it, and iOS then scrolls that button into
    // view. Cancelling the focus leaves the click intact.
    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== 0) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const timeInput = timeInputFromTarget(target);
      if (
        timeInput &&
        window.matchMedia("(pointer: coarse)").matches &&
        document.activeElement !== timeInput
      ) {
        timeInput.focus({ preventScroll: true });
      }
      if (
        target.closest("input, textarea, select, [contenteditable='true']")
      ) {
        return;
      }
      if (!target.closest("button, a")) return;
      event.preventDefault();
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("mousedown", onMouseDown, true);
    return () => {
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("mousedown", onMouseDown, true);
    };
  }, []);

  function pinStepScroll(
    scroller: HTMLDivElement,
    top: number,
    docTop: number,
    hold: HTMLInputElement | null
  ) {
    releaseScrollPinRef.current?.();
    const token = ++scrollRestoreTokenRef.current;
    let applying = false;
    let failed = 0;
    const restore = () => {
      if (scrollRestoreTokenRef.current !== token || applying) return;
      const doc = document.scrollingElement;
      // Clamp so a shorter page cannot make this bounce off the new bottom.
      const nextTop = clampScrollTop(scroller, top);
      const nextDoc = doc ? clampScrollTop(doc, docTop) : 0;
      const scrollerMoved = scroller.scrollTop !== nextTop;
      const docMoved = !!doc && doc.scrollTop !== nextDoc;
      if (!scrollerMoved && !docMoved) return;
      if (failed > 8) return;
      applying = true;
      if (scrollerMoved) scroller.scrollTop = nextTop;
      if (docMoved && doc) doc.scrollTop = nextDoc;
      applying = false;
      if (
        scroller.scrollTop !== nextTop ||
        (doc && docMoved && doc.scrollTop !== nextDoc)
      ) {
        failed += 1;
      }
    };
    const onScroll = () => restore();
    scroller.addEventListener("scroll", onScroll);
    document.addEventListener("scroll", onScroll, true);
    const timer = hold ? 0 : window.setTimeout(release, 500);
    function onBlur() {
      timeScrollLockRef.current = null;
      release();
    }
    function onFocus() {
      restore();
    }
    function release() {
      if (timer) window.clearTimeout(timer);
      scroller.removeEventListener("scroll", onScroll);
      document.removeEventListener("scroll", onScroll, true);
      hold?.removeEventListener("blur", onBlur);
      hold?.removeEventListener("focus", onFocus);
      if (releaseScrollPinRef.current === release) {
        releaseScrollPinRef.current = null;
      }
    }
    if (hold) {
      hold.addEventListener("blur", onBlur);
      hold.addEventListener("focus", onFocus);
    }
    releaseScrollPinRef.current = release;
    restore();
  }

  function onStepPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!isTouchLikePointer(event.pointerType)) return;
    const timeInput = timeInputFromTarget(event.target);
    const top = event.currentTarget.scrollTop;
    const docTop = document.scrollingElement?.scrollTop ?? 0;
    if (timeInput) {
      // The picker scrolls this field into view as soon as the touch starts,
      // and again each time the time changes. Hold the wizard still until
      // the field blurs. A drag releases the hold.
      timeScrollLockRef.current = { top, docTop };
      tapScrollLockRef.current = {
        top,
        docTop,
        y: event.clientY,
        skip: false,
        timeInput,
      };
      pinStepScroll(event.currentTarget, top, docTop, timeInput);
      return;
    }
    scrollRestoreTokenRef.current += 1;
    releaseScrollPinRef.current?.();
    timeScrollLockRef.current = null;
    const target = event.target;
    const skip =
      target instanceof Element &&
      Boolean(
        target.closest("input, textarea, select, [contenteditable='true']")
      );
    tapScrollLockRef.current = {
      top,
      docTop,
      y: event.clientY,
      skip,
      timeInput: null,
    };
  }

  function onStepPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const start = tapScrollLockRef.current;
    if (!start?.timeInput || !isTouchLikePointer(event.pointerType)) return;
    if (Math.abs(event.clientY - start.y) <= 8) return;
    timeScrollLockRef.current = null;
    releaseScrollPinRef.current?.();
    tapScrollLockRef.current = { ...start, timeInput: null, skip: true };
  }

  function onStepPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const start = tapScrollLockRef.current;
    tapScrollLockRef.current = null;
    if (!start || !isTouchLikePointer(event.pointerType)) return;
    if (start.timeInput) return;
    if (Math.abs(event.clientY - start.y) > 8) return;
    if (start.skip) return;
    pinStepScroll(event.currentTarget, start.top, start.docTop, null);
  }

  function onStepPointerCancel(event: ReactPointerEvent<HTMLDivElement>) {
    const start = tapScrollLockRef.current;
    tapScrollLockRef.current = null;
    if (!start?.timeInput) return;
    // Opening the picker can cancel the touch. Keep the hold for a tap.
    // A cancelled drag should be free to scroll.
    if (Math.abs(event.clientY - start.y) <= 8) return;
    timeScrollLockRef.current = null;
    releaseScrollPinRef.current?.();
  }
  const [selectedAddOnIds, setSelectedAddOnIds] = useState<string[]>([]);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [requestDialogOpen, setRequestDialogOpen] = useState(false);
  const [phoneConfirmOpen, setPhoneConfirmOpen] = useState(false);
  const [isPaying, setIsPaying] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentOption, setPaymentOption] = useState<"deposit" | "full">(
    "full"
  );
  const sessionRoadDistancesRef = useRef(sessionRoadDistances);
  const accountRoles = useMemo(() => getUserRoles(user), [user]);
  const serviceRole =
    accountRoles.length > 1 ? selectedService : (accountRoles[0] ?? null);
  const offeredPackages = useMemo(
    () =>
      serviceRole
        ? clientPackages.filter((pkg) =>
            matchesServiceRole(pkg.role, serviceRole, accountRoles)
          )
        : accountRoles.length > 1
          ? []
          : clientPackages,
    [clientPackages, serviceRole, accountRoles]
  );
  const packages = useMemo(
    () => toPackageOptions(offeredPackages),
    [offeredPackages]
  );

  const selectedEvent = useMemo(
    () =>
      clientPackages.find(
        (pkg) => normalizePackageId(pkg._id) === selectedPackageId
      ) ?? null,
    [clientPackages, selectedPackageId]
  );

  const eventSessions = useMemo(
    () => (selectedEvent ? getEventSessions(selectedEvent) : []),
    [selectedEvent]
  );
  const dayMode = selectedEvent ? getEventDayMode(selectedEvent) : "same_day";

  const nextSessionToSchedule = useMemo(() => {
    const scheduledOrders = new Set(sessions.map((session) => session.order));
    return (
      eventSessions.find((session) => !scheduledOrders.has(session.order)) ??
      null
    );
  }, [eventSessions, sessions]);

  const scheduledDates = useMemo(
    () => sessions.map((session) => session.date),
    [sessions]
  );

  const timeSlots = useMemo(() => settings?.time_slots ?? [], [settings]);

  const isDateFullyBooked = (date: Date) =>
    timeSlots.length > 0 &&
    timeSlots.every((slot) => isSlotTaken(date, slot, bookedSlots, sessions));

  const blockedDateKeys = useMemo(
    () => buildBlockedDateSet(blockedDates),
    [blockedDates]
  );

  const bookingUntil = useMemo(
    () =>
      getEffectiveBookingUntil({
        booking_until: settings?.booking_until,
        max_booking_year: settings?.max_booking_year,
      }),
    [settings?.booking_until, settings?.max_booking_year]
  );

  const bookingCalendarEndMonth = useMemo(() => {
    const [year, month] = bookingUntil.split("-").map(Number);
    return new Date(year, month - 1, 1);
  }, [bookingUntil]);

  const selectedDateKey = selectedDate ? toDateKey(selectedDate) : null;
  const isSlotSelected = (slot: TimeSlot) =>
    selectedTimeSlot !== null && timeSlotsMatch(selectedTimeSlot, slot);
  const selectionTaken = slotMode
    ? !selectedDate ||
      !selectedTimeSlot ||
      isSlotTaken(selectedDate, selectedTimeSlot, bookedSlots, sessions)
    : readyByLoading || !chosenReadyBy;

  const offeredStyles = useMemo(
    () =>
      serviceRole
        ? styles.filter((style) =>
            matchesServiceRole(style.role, serviceRole, accountRoles)
          )
        : accountRoles.length > 1
          ? []
          : styles,
    [styles, serviceRole, accountRoles]
  );
  const usesLooks = roleUsesLooks(serviceRole);
  const styleExtrasOffered =
    settings?.charge_by !== "style" && hasStyleExtras(offeredStyles);
  // Charging by event: makeup artists pick a look, hairstylists pick a hairstyle, and
  // other roles pick a style only when some styles carry an extra charge.
  const showStyleStep =
    offeredStyles.length > 0 &&
    (settings?.charge_by === "style" ||
      requiresEventStyleChoice(serviceRole, offeredStyles));

  const stepOrder = useMemo(
    () =>
      buildStepOrder(
        showStyleStep,
        addOns.length > 0,
        settings?.booking_requests === true,
        accountRoles.length > 1
      ),
    [showStyleStep, addOns, settings?.booking_requests, accountRoles.length]
  );

  const styleText = usesLooks
    ? {
        step: t.stepLook,
        choose: t.chooseLook,
        helper: t.chooseLookHelper,
        forSession: t.chooseLookForSession,
        noneAvailable: t.noLooksAvailable,
      }
    : {
        step: t.stepStyle,
        choose: serviceRole === "hairstylist" ? t.chooseHairstyle : t.chooseStyle,
        helper: t.chooseStyleHelper,
        forSession: t.chooseStyleForSession,
        noneAvailable: t.noStylesAvailable,
      };

  const progressSteps = useMemo(
    () =>
      PROGRESS_STEPS.filter(
        (progressStep) =>
          progressStep.key !== "style" || stepOrder.includes("style")
      ),
    [stepOrder]
  );

  const progressValue = useMemo(() => {
    const key = bookingStepToProgressKey(step);
    const index = progressSteps.findIndex((progressStep) => progressStep.key === key);
    return index >= 0 ? index + 1 : 1;
  }, [step, progressSteps]);

  const whatsappUrl = useMemo(
    () =>
      user
        ? buildWhatsAppProfileUrl(user.country_code, user.mobile)
        : null,
    [user]
  );

  const styleCategories = useMemo(
    () =>
      [...offeredStyles]
        .sort((a, b) => a.order - b.order)
        .map((style) => {
          const id = normalizePackageId(style._id);
          return {
            id,
            name: style.name,
            variants: [...style.variants]
              .sort((a, b) => a.order - b.order)
              .map((variant) => ({
                id: buildStyleVariantId(id, variant.order),
                name: variant.name,
                price: variant.price,
                deposit: variant.deposit,
                imageSrcs: variant.image_urls,
              })),
          };
        })
        .filter((style) => style.id.length > 0),
    [offeredStyles]
  );

  const chargeBy = settings?.charge_by ?? "package";

  const hotDatePriceMap = useMemo(
    () => buildHotDatePriceMap(hotDates),
    [hotDates]
  );

  const selectedSessionStyles = useMemo(() => {
    return sessions
      .map((session) => {
        const variantId = styleVariantBySessionKey[session.client_key];
        if (!variantId) return null;

        const variant = resolveStyleVariant(variantId, offeredStyles);
        if (!variant) return null;

        const separatorIndex = variantId.lastIndexOf(":");
        const styleDocId = variantId.slice(0, separatorIndex);
        const variantOrder = Number.parseInt(
          variantId.slice(separatorIndex + 1),
          10
        );
        const overridePrice =
          styleDocId && !Number.isNaN(variantOrder)
            ? getStyleHotDatePrice(
                hotDatePriceMap,
                session.date,
                styleDocId,
                variantOrder
              )
            : undefined;

        const price = resolveEffectivePrice(variant.price, overridePrice);
        return {
          name: `${session.name} — ${variant.categoryName} — ${variant.name}`,
          price,
          deposit: resolveDepositRm(variant.deposit, variant.depositType, price),
          morningCall: getMorningCallCharge(settings?.morning_call, [session]),
        };
      })
      .filter((style): style is NonNullable<typeof style> => style !== null);
  }, [
    sessions,
    styleVariantBySessionKey,
    offeredStyles,
    hotDatePriceMap,
    settings?.morning_call,
  ]);

  const reviewStyleBySessionKey = useMemo(() => {
    const labels: Record<string, string | undefined> = {};
    for (const session of sessions) {
      const variantId = styleVariantBySessionKey[session.client_key];
      const variant = variantId ? resolveStyleVariant(variantId, offeredStyles) : null;
      if (variant) {
        labels[session.client_key] = `${variant.categoryName} — ${variant.name}`;
      }
    }
    return labels;
  }, [sessions, styleVariantBySessionKey, offeredStyles]);

  const selectedStyleExtras = useMemo(() => {
    if (!styleExtrasOffered) return [];
    return sessions.flatMap((session) => {
      const variantId = styleVariantBySessionKey[session.client_key];
      const variant = variantId ? resolveStyleVariant(variantId, offeredStyles) : null;
      if (!variant || variant.extraRm <= 0) return [];
      return [
        {
          name: styleExtraLabel(
            session.name,
            `${variant.categoryName} — ${variant.name}`
          ),
          price: variant.extraRm,
        },
      ];
    });
  }, [styleExtrasOffered, sessions, styleVariantBySessionKey, offeredStyles]);

  const allSessionsStyled =
    (chargeBy !== "style" && !showStyleStep) ||
    (sessions.length > 0 &&
      sessions.every((session) => styleVariantBySessionKey[session.client_key]));

  const addOnOptions = useMemo(
    () =>
      (addOns as CatalogAddOn[]).map((addOn, index) => {
        const id = normalizePackageId(addOn._id);
        return {
          id: id.length > 0 ? id : `addon-${index}`,
          name: addOn.name,
          description: addOn.description,
          price: addOn.price,
        };
      }),
    [addOns]
  );

  const selectedAddOnItems = useMemo(
    () =>
      addOnOptions.filter((addOn) => selectedAddOnIds.includes(addOn.id)),
    [addOnOptions, selectedAddOnIds]
  );

  const travelPricing = settings
    ? getTravelPricing(settings.travel, chargeBy)
    : ({ kind: "none" } as const);
  const travelOrigin =
    settings &&
    (travelPricing.kind === "distance" || travelPricing.kind === "hybrid")
      ? settings.travel.location.location
      : null;
  const baseAddress = settings?.travel.location ?? null;
  const regionPrices =
    travelPricing.kind === "region_fixed"
      ? travelPricing.prices
      : travelPricing.kind === "region_per_event"
        ? selectedEvent?.region_prices
        : undefined;
  const regionPricingEnabled =
    travelPricing.kind === "region_fixed" ||
    (travelPricing.kind === "region_per_event" && selectedEvent !== null);
  const venueLocations = useMemo(() => {
    const fromSessions = sessions.map((session) =>
      session.walk_in ? null : session.location
    );
    if (draftWalkIn) return [...fromSessions, null];
    if (draftLocation) return [...fromSessions, draftLocation];
    return fromSessions;
  }, [sessions, draftWalkIn, draftLocation]);
  const travelSessions = useMemo(() => {
    const fromSessions: Array<{
      client_key: string;
      location?: Address;
      walk_in?: boolean;
    }> = sessions.map((session) => ({
      client_key: session.client_key,
      location: session.location,
      walk_in: session.walk_in,
    }));
    if (draftWalkIn && baseAddress) {
      fromSessions.push({
        client_key: DRAFT_SESSION_KEY,
        location: baseAddress,
        walk_in: true,
      });
    } else if (draftLocation) {
      fromSessions.push({
        client_key: DRAFT_SESSION_KEY,
        location: draftLocation,
      });
    }
    return fromSessions;
  }, [sessions, draftWalkIn, draftLocation, baseAddress]);
  const regionQuote = useRegionQuote(
    venueLocations,
    regionPrices,
    regionPricingEnabled
  );
  const baseRegion = settings?.travel.base_region;
  const hybridPricing = travelPricing.kind === "hybrid";
  const hybridVenueRegions = useVenueRegions(
    venueLocations,
    hybridPricing && !!baseRegion
  );
  const accommodationByClient =
    settings?.travel.accommodation_by === "client" && !!baseRegion;
  const outOfStateCheck = useOutOfStateVenues(
    venueLocations,
    baseRegion,
    accommodationByClient
  );
  const [accommodationDialogOpen, setAccommodationDialogOpen] = useState(false);
  const unservedRegions = useMemo(
    () => getUnservedRegions(settings?.travel),
    [settings?.travel]
  );
  const unservedCheck = useUnservedVenues(venueLocations, unservedRegions);
  const unservedRegion =
    unservedCheck.status === "ready" ? unservedCheck.unservedRegion : null;
  const [unservedDialogOpen, setUnservedDialogOpen] = useState(false);
  const regionPriceRm =
    regionQuote.status === "ready" && regionQuote.result?.ok
      ? regionQuote.result.priceRm
      : null;

  const hybridQuote = useMemo(() => {
    if (!hybridPricing || !selectedEvent || !selectedPackageId) return null;
    if (!baseRegion) return { error: t.venueStateUnavailable };
    const inputs: {
      clientKey: string;
      regionId: typeof baseRegion | null;
      date: Date;
      walkIn: boolean;
    }[] = [];
    for (const session of sessions) {
      if (session.walk_in) {
        inputs.push({
          clientKey: session.client_key,
          regionId: baseRegion,
          date: session.date,
          walkIn: true,
        });
        continue;
      }
      if (!session.location) continue;
      const region = hybridVenueRegions[venueKey(session.location.location)];
      if (region?.status === "error") return { error: t.venueStateUnavailable };
      if (region?.status !== "ready") return { pending: true as const };
      inputs.push({
        clientKey: session.client_key,
        regionId: region.regionId,
        date: session.date,
        walkIn: false,
      });
    }
    if (sessions.length === 0 && selectedDate) {
      if (draftWalkIn) {
        inputs.push({
          clientKey: DRAFT_SESSION_KEY,
          regionId: baseRegion,
          date: selectedDate,
          walkIn: true,
        });
      } else if (draftLocation) {
        const region = hybridVenueRegions[venueKey(draftLocation.location)];
        if (region?.status === "error") return { error: t.venueStateUnavailable };
        if (region?.status !== "ready") return { pending: true as const };
        inputs.push({
          clientKey: DRAFT_SESSION_KEY,
          regionId: region.regionId,
          date: selectedDate,
          walkIn: false,
        });
      }
    }
    if (inputs.length === 0) return { pending: true as const };
    const result = quoteHybridEvent({
      baseRegion,
      eventPrice: selectedEvent.price ?? 0,
      regionPrices: selectedEvent.region_prices,
      eventId: selectedPackageId,
      hotDatePriceMap,
      sessions: inputs,
    });
    if (!result.ok) {
      return {
        error: result.regionId
          ? format(t.regionNotServed, {
              region: getRegionLabel(result.regionId),
            })
          : t.venueOutsideServiceArea,
      };
    }
    return { parts: hybridQuotationParts(selectedEvent.name, result) };
  }, [
    hybridPricing,
    selectedEvent,
    selectedPackageId,
    baseRegion,
    sessions,
    hybridVenueRegions,
    hotDatePriceMap,
    selectedDate,
    draftWalkIn,
    draftLocation,
    t,
    format,
  ]);

  const inStateDistanceKeys = useMemo(() => {
    if (!hybridPricing || !baseRegion) return null;
    const keys: string[] = [];
    for (const session of travelSessions) {
      if (session.walk_in || !session.location) continue;
      const region = hybridVenueRegions[venueKey(session.location.location)];
      if (region?.status === "ready" && region.regionId === baseRegion) {
        keys.push(session.client_key);
      }
    }
    return keys.join(",");
  }, [hybridPricing, baseRegion, travelSessions, hybridVenueRegions]);

  const distanceKmBySessionKey = useMemo(() => {
    const distances: Record<string, number | undefined> = {};

    for (const session of sessions) {
      if (session.walk_in) {
        distances[session.client_key] = 0;
        continue;
      }
      const roadDistance = sessionRoadDistances[session.client_key];
      distances[session.client_key] =
        roadDistance?.status === "ready" ? roadDistance.distanceKm : undefined;
    }

    return distances;
  }, [sessions, sessionRoadDistances]);

  const eventPriceRm = useMemo(() => {
    if (!selectedEvent || !selectedPackageId) return 0;
    const hotDatePrice = getEventHotDatePrice(
      hotDatePriceMap,
      scheduledDates,
      selectedPackageId
    );
    return travelPricing.kind === "region_per_event" && regionPriceRm !== null
      ? getRegionEventPrice(regionPriceRm, hotDatePrice)
      : resolveEffectivePrice(selectedEvent.price ?? 0, hotDatePrice);
  }, [
    selectedEvent,
    selectedPackageId,
    hotDatePriceMap,
    scheduledDates,
    travelPricing.kind,
    regionPriceRm,
  ]);

  const includeProcessingFee = settings?.payment.method === "payment_gateway";
  const quotation = useMemo(() => {
    const hybridParts =
      hybridQuote && "parts" in hybridQuote ? hybridQuote.parts : null;
    const packages =
      selectedEvent && selectedPackageId
        ? [
            {
              name: hybridParts?.primary.name ?? selectedEvent.name,
              price: hybridParts?.primary.priceRm ?? eventPriceRm,
              deposit:
                chargeBy === "style"
                  ? 0
                  : resolveDepositRm(
                      selectedEvent.deposit,
                      selectedEvent.deposit_type,
                      hybridParts?.depositBaseRm ?? eventPriceRm
                    ),
              morningCall: getMorningCallCharge(
                settings?.morning_call,
                sessions
              ),
            },
          ]
        : [];
    const inStateKeys = hybridParts
      ? new Set(hybridParts.inStateSessionKeys)
      : null;
    const distanceSessions = inStateKeys
      ? sessions.filter((session) => inStateKeys.has(session.client_key))
      : sessions;
    const base = calculateBookingQuotation({
      chargeBy,
      selectedPackages: applyPaxToPricedItems(packages, pax),
      selectedSessionStyles:
        chargeBy === "style"
          ? applyPaxToPricedItems(selectedSessionStyles, pax)
          : undefined,
      selectedStyleExtras: applyPaxToPricedItems(selectedStyleExtras, pax),
      selectedAddOns: selectedAddOnItems.map((addOn) => ({
        name: addOn.name,
        price: addOn.price,
      })),
      extraEventLines: hybridParts?.extraLines.map((line) => ({
        label: line.label,
        price: line.priceRm * pax,
      })),
      travel:
        settings &&
        (travelPricing.kind === "distance" || travelPricing.kind === "hybrid")
          ? {
              enabled: true,
              ratePerKm: settings.travel.rate_per_km,
              longDistanceRatePerKm: settings.travel.long_distance_rate_per_km,
              longDistanceThresholdKm:
                settings.travel.long_distance_threshold_km,
              distanceRates: getDistanceRates(settings.travel),
              timeSlots: settings.time_slots,
              sessions: distanceSessions,
              distanceKmBySessionKey,
            }
          : travelPricing.kind === "region_fixed" && regionPriceRm !== null
            ? { kind: "region", feeRm: regionPriceRm }
            : undefined,
    });
    return includeProcessingFee ? applyPaymentProcessingFee(base) : base;
  }, [
    includeProcessingFee,
    settings,
    travelPricing.kind,
    regionPriceRm,
    chargeBy,
    selectedEvent,
    selectedPackageId,
    eventPriceRm,
    hybridQuote,
    selectedSessionStyles,
    selectedStyleExtras,
    selectedAddOnItems,
    sessions,
    distanceKmBySessionKey,
    pax,
  ]);

  const balanceDueBeforeDays = settings?.payment.balance_due_before ?? 3;
  const manualTransfer = settings
    ? toManualTransferDetails(settings.payment)
    : null;
  const mustPayFull = useMemo(
    () => requiresFullPayment(sessions, balanceDueBeforeDays),
    [sessions, balanceDueBeforeDays]
  );
  /** The stylist approves first; the client picks deposit or full on the booking page after approval. */
  const requestMode = settings?.booking_requests === true;
  const effectivePaymentOption = mustPayFull
    ? "full"
    : requestMode
      ? "deposit"
      : paymentOption;
  const payableQuotation = useMemo(
    () => applyPaymentOption(quotation, effectivePaymentOption),
    [quotation, effectivePaymentOption]
  );
  useEffect(() => {
    if (mustPayFull && paymentOption !== "full") {
      setPaymentOption("full");
    }
  }, [mustPayFull, paymentOption]);

  const clientInfo = settings?.client_info;
  const contactDetailsValid =
    contact.name.trim().length > 0 &&
    contact.email.trim().length > 0 &&
    Boolean(contact.country_code?.trim()) &&
    isValidPhoneNumber(contact.mobile ?? "") &&
    party.length === pax &&
    party.every(
      (member) =>
        member.name.trim().length > 0 &&
        isClientInfoComplete(clientInfo, {
          instagram: member.instagram,
          answers: member.answers,
        })
    );

  function resizeParty(nextPax: number) {
    const clamped = Math.min(MAX_BOOKING_PAX, Math.max(1, nextPax));
    setPax(clamped);
    setParty((current) => {
      if (clamped === current.length) return current;
      if (clamped < current.length) return current.slice(0, clamped);
      return [
        ...current,
        ...Array.from({ length: clamped - current.length }, () => ({
          name: "",
          instagram: "",
          answers: {},
          moodboard: [] as MoodboardPhoto[],
        })),
      ];
    });
  }

  function updatePartyMember(
    index: number,
    patch: Partial<(typeof party)[number]>
  ) {
    setParty((current) =>
      current.map((member, i) =>
        i === index ? { ...member, ...patch } : member
      )
    );
    if (index === 0 && patch.name !== undefined) {
      setContact((current) => ({ ...current, name: patch.name! }));
    }
  }

  function applyCatalog(data: {
    packages?: ClientPackage[];
    styles?: ClientStyleCategory[];
    add_ons?: AddOn[];
    settings?: PublicSetting;
    booked_slots?: PublicBookedSlot[];
    hot_dates?: HotDateLookup[];
    blocked_dates?: string[];
    scheduling?: SchedulingMode;
  }) {
    const fetchedPackages = data.packages ?? [];
    const packageOptions = toPackageOptions(fetchedPackages);
    setClientPackages(fetchedPackages);
    setStyles(data.styles ?? []);
    setAddOns(data.add_ons ?? []);
    setSettings(data.settings ?? null);
    setBookedSlots(data.booked_slots ?? []);
    setHotDates(data.hot_dates ?? []);
    setBlockedDates(data.blocked_dates ?? []);
    setScheduling(data.scheduling === "dynamic" ? "dynamic" : "slot");
    const taggedRoles = new Set(
      fetchedPackages
        .map((pkg) => pkg.role)
        .filter((role): role is UserRole => Boolean(role))
    );
    const severalServices =
      getUserRoles(user).length > 1 || taggedRoles.size > 1;
    setSelectedPackageId((current) =>
      current ?? (severalServices ? null : (packageOptions[0]?.id ?? null))
    );
    setStyleCategoryBySessionKey({});
    setStyleVariantBySessionKey({});
    setSelectedAddOnIds([]);
    setTermsAccepted(false);
  }

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timeoutId = window.setTimeout(() => setIntroHold(false), reduced ? 0 : 1100);
    return () => window.clearTimeout(timeoutId);
  }, []);

  useEffect(() => {
    let cancelled = false;
    catalogLoadedRef.current = false;
    setBookNowError(null);
    setLoading(true);

    void (async () => {
      try {
        const response = await fetch(
          `/api/client/${encodeURIComponent(client)}`
        );
        if (!response.ok) return;
        const data = (await response.json()) as { user?: PublicProfile };
        if (!cancelled && data.user) setUser(data.user);
      } catch (error) {
        console.error(error);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [client]);

  useEffect(() => {
    setSessions((current) =>
      current.filter((session) => session.packageId === selectedPackageId)
    );
    setSelectedDate(undefined);
    setReadyBy("");
    setPickedSlot(null);
    setDraftLocation(null);
    setDraftWalkIn(false);
    setSameLocationForAll(true);
    setStyleCategoryBySessionKey({});
    setStyleVariantBySessionKey({});
    setSelectedAddOnIds([]);
    setTermsAccepted(false);
  }, [selectedPackageId]);

  const selectedWalkInMode = selectedEvent?.walk_in_mode ?? "default";

  useEffect(() => {
    if (selectedWalkInMode === "only" && baseAddress) {
      setDraftWalkIn(true);
      setDraftLocation(null);
      return;
    }

    if (selectedWalkInMode === "disabled") {
      setDraftWalkIn(false);
    }
  }, [selectedWalkInMode, baseAddress]);

  const draftLocationSet =
    selectedWalkInMode === "only"
      ? Boolean(baseAddress)
      : draftWalkIn
        ? Boolean(baseAddress)
        : Boolean(draftLocation);
  const draftVenueKey = draftWalkIn
    ? "walk-in"
    : draftLocation
      ? `${draftLocation.location.lat.toFixed(6)},${draftLocation.location.lng.toFixed(6)}`
      : "";

  useEffect(() => {
    setReadyBy("");
  }, [draftVenueKey]);

  useEffect(() => {
    if (slotMode) return;
    if (
      step !== "datetime" ||
      !selectedDateKey ||
      !selectedPackageId ||
      !nextSessionToSchedule
    ) {
      return;
    }
    if (!draftLocationSet) {
      setReadyByOptions([]);
      setReadyByLoading(false);
      return;
    }
    if (unservedCheck.status === "loading") return;
    if (unservedRegion) {
      setReadyByOptions([]);
      setReadyByLoading(false);
      return;
    }
    const controller = new AbortController();
    setReadyByLoading(true);
    void fetch(`/api/client/${encodeURIComponent(client)}/availability`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        eventId: selectedPackageId,
        sessionOrder: nextSessionToSchedule.order,
        date: selectedDateKey,
        ...(draftWalkIn
          ? { walkIn: true }
          : draftLocation
            ? { location: draftLocation }
            : {}),
        ownSessions: sessions.map((session) => ({
          date: toDateKey(session.date),
          startTime: session.time_slot.startTime,
          ...(session.ready_by ? { readyBy: session.ready_by } : {}),
          sessionOrder: session.order,
          ...(session.location ? { location: session.location } : {}),
          ...(session.walk_in ? { walkIn: true } : {}),
        })),
      }),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("availability");
        return response.json() as Promise<{
          durationMinutes?: number;
          readyBy?: Array<{
            time: string;
            startTime: string;
            available: boolean;
            travel: "ok" | "tight" | "unknown";
          }>;
        }>;
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        setReadyByOptions(data.readyBy ?? []);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.error(error);
        setReadyByOptions([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setReadyByLoading(false);
      });
    return () => controller.abort();
  }, [
    step,
    selectedDateKey,
    selectedPackageId,
    nextSessionToSchedule,
    sessions,
    client,
    draftLocationSet,
    draftWalkIn,
    draftVenueKey,
    draftLocation,
    unservedCheck.status,
    unservedRegion,
    slotMode,
  ]);

  useEffect(() => {
    sessionRoadDistancesRef.current = sessionRoadDistances;
  }, [sessionRoadDistances]);

  useEffect(() => {
    if (!travelOrigin) {
      setSessionRoadDistances({});
      return;
    }

    const inStateKeys =
      travelPricing.kind === "hybrid"
        ? new Set(inStateDistanceKeys?.split(",").filter(Boolean))
        : null;
    const sessionsWithLocation = travelSessions.filter(
      (session): session is typeof session & { location: Address } =>
        Boolean(session.location) &&
        !session.walk_in &&
        (inStateKeys === null || inStateKeys.has(session.client_key))
    );

    if (sessionsWithLocation.length === 0) {
      setSessionRoadDistances({});
      return;
    }

    const requestGroups = new Map<
      string,
      {
        requestKey: string;
        destination: LocationCoordinates;
        sessionKeys: string[];
      }
    >();

    for (const session of sessionsWithLocation) {
      const requestKey = buildTravelDistanceRequestKey(
        travelOrigin,
        session.location.location
      );
      const existingGroup = requestGroups.get(requestKey);

      if (existingGroup) {
        existingGroup.sessionKeys.push(session.client_key);
        continue;
      }

      requestGroups.set(requestKey, {
        requestKey,
        destination: session.location.location,
        sessionKeys: [session.client_key],
      });
    }

    const currentDistances = sessionRoadDistancesRef.current;
    const groupsToFetch = Array.from(requestGroups.values()).filter((group) =>
      !group.sessionKeys.some((sessionKey) => {
        const currentDistance = currentDistances[sessionKey];
        return (
          currentDistance?.requestKey === group.requestKey &&
          currentDistance.status === "ready"
        );
      })
    );

    setSessionRoadDistances((current) => {
      const next: Record<string, SessionRoadDistance> = {};

      for (const group of requestGroups.values()) {
        const cachedDistance = group.sessionKeys
          .map((sessionKey) => current[sessionKey])
          .find(
            (entry) =>
              entry?.requestKey === group.requestKey && entry.status === "ready"
          );

        const sharedEntry =
          cachedDistance ?? ({ requestKey: group.requestKey, status: "loading" } as const);

        for (const sessionKey of group.sessionKeys) {
          next[sessionKey] = sharedEntry;
        }
      }

      return next;
    });

    if (groupsToFetch.length === 0) return;

    const abortController = new AbortController();

    void Promise.all(
      groupsToFetch.map(async (group) => {
        try {
          const result = await requestTravelDistance(
            travelOrigin,
            group.destination,
            abortController.signal
          );

          setSessionRoadDistances((current) => {
            let changed = false;
            const next = { ...current };

            for (const sessionKey of group.sessionKeys) {
              const currentDistance = current[sessionKey];
              if (!currentDistance || currentDistance.requestKey !== group.requestKey) {
                continue;
              }

              next[sessionKey] = {
                requestKey: group.requestKey,
                status: "ready",
                distanceKm: result.distanceKm,
              };
              changed = true;
            }

            return changed ? next : current;
          });
        } catch (error) {
          if (abortController.signal.aborted) return;

          console.error(error);

          setSessionRoadDistances((current) => {
            let changed = false;
            const next = { ...current };

            for (const sessionKey of group.sessionKeys) {
              const currentDistance = current[sessionKey];
              if (!currentDistance || currentDistance.requestKey !== group.requestKey) {
                continue;
              }

              next[sessionKey] = {
                requestKey: group.requestKey,
                status: "error",
              };
              changed = true;
            }

            return changed ? next : current;
          });
        }
      })
    );

    return () => {
      abortController.abort();
    };
  }, [travelSessions, travelOrigin?.lat, travelOrigin?.lng, travelPricing.kind, inStateDistanceKeys]);

  function commitDraftSession() {
    if (
      !nextSessionToSchedule ||
      !selectedPackageId ||
      !selectedDate ||
      !selectedTimeSlot ||
      !readyBy ||
      !draftLocationSet
    ) {
      return null;
    }
    if (isPastBookingWindow(selectedDate, bookingUntil)) {
      return null;
    }
    if (isDateBlocked(selectedDate, blockedDateKeys)) {
      return null;
    }
    if (!isDateAllowedForEvent(dayMode, selectedDate, scheduledDates)) {
      return null;
    }
    if (selectionTaken) {
      return null;
    }

    const clientKey = crypto.randomUUID();
    const nextSessions: SessionForm[] = [
      ...sessions,
      {
        client_key: clientKey,
        status: "scheduled" as const,
        order: nextSessionToSchedule.order,
        name: nextSessionToSchedule.name,
        packageId: selectedPackageId,
        date: normalizeSessionDate(selectedDate),
        time_slot: selectedTimeSlot,
        ready_by: readyBy,
        location: draftWalkIn ? baseAddress ?? undefined : draftLocation ?? undefined,
        walk_in: draftWalkIn || undefined,
      },
    ].sort((a, b) => a.order - b.order);
    setSessionRoadDistances((current) => {
      const draft = current[DRAFT_SESSION_KEY];
      if (!draft) return current;
      return { ...current, [clientKey]: draft };
    });
    setSessions(nextSessions);
    setReadyBy("");
    setSelectedDate(
      dayMode === "same_day" && nextSessions.length < eventSessions.length
        ? selectedDate
        : undefined
    );
    if (!sameLocationForAll) {
      setDraftLocation(null);
      setDraftWalkIn(selectedWalkInMode === "only");
    }
    return nextSessions;
  }

  function handleAddSession() {
    if (unservedRegion) {
      setUnservedDialogOpen(true);
      return;
    }
    if (outOfStateCheck.status === "ready" && outOfStateCheck.outOfState) {
      pendingDatetimeActionRef.current = "add";
      setAccommodationDialogOpen(true);
      return;
    }
    const nextSessions = commitDraftSession();
    if (!nextSessions) return;
    timeScrollLockRef.current = null;
    releaseScrollPinRef.current?.();
    scrollDatetimeAfterAddRef.current = true;
  }

  function handleRemoveSession(clientKey: string) {
    setSessions((current) =>
      current.filter((session) => session.client_key !== clientKey)
    );
    setStyleCategoryBySessionKey((current) => {
      const next = { ...current };
      delete next[clientKey];
      return next;
    });
    setStyleVariantBySessionKey((current) => {
      const next = { ...current };
      delete next[clientKey];
      return next;
    });
  }

  const isSingleSessionEvent = eventSessions.length === 1;

  const allSessionsScheduled =
    eventSessions.length > 0 && sessions.length === eventSessions.length;

  const allLocationsSet =
    sessions.length > 0 && sessions.every((session) => session.location);
  const regionVenuesReady = allLocationsSet || draftLocationSet;
  const allDistancesReady =
    !travelOrigin ||
    sessions.every((session) => {
      if (session.walk_in || !session.location) return true;
      if (hybridPricing && baseRegion) {
        const region = hybridVenueRegions[venueKey(session.location.location)];
        if (region?.status !== "ready") return false;
        if (region.regionId !== baseRegion) return true;
      }
      return sessionRoadDistances[session.client_key]?.status === "ready";
    });
  const draftDistanceReady =
    !travelOrigin ||
    draftWalkIn ||
    !draftLocation ||
    (hybridPricing && baseRegion
      ? (() => {
          const region = hybridVenueRegions[venueKey(draftLocation.location)];
          if (region?.status !== "ready") return false;
          if (region.regionId !== baseRegion) return true;
          return sessionRoadDistances[DRAFT_SESSION_KEY]?.status === "ready";
        })()
      : sessionRoadDistances[DRAFT_SESSION_KEY]?.status === "ready");

  const hybridQuoteReady =
    !hybridPricing || (hybridQuote !== null && "parts" in hybridQuote);
  const regionReady =
    hybridPricing
      ? hybridQuoteReady
      : !regionPricingEnabled ||
        (regionQuote.status === "ready" && regionQuote.result?.ok !== false);
  const regionMessage = unservedRegion
    ? null
    : hybridPricing
      ? !allLocationsSet
        ? null
        : !hybridQuote || "pending" in hybridQuote
          ? { text: t.checkingVenueState, isError: false }
          : "error" in hybridQuote
            ? { text: hybridQuote.error, isError: true }
            : null
      : !regionPricingEnabled || !regionVenuesReady
        ? null
        : regionQuote.status === "loading"
          ? { text: t.checkingVenueState, isError: false }
          : regionQuote.status === "error"
            ? { text: t.venueStateUnavailable, isError: true }
            : regionQuote.result && !regionQuote.result.ok
              ? {
                  text: regionQuote.result.regionId
                    ? format(t.regionNotServed, {
                        region: getRegionLabel(regionQuote.result.regionId),
                      })
                    : t.venueOutsideServiceArea,
                  isError: true,
                }
              : null;

  const sessionLocationHelperTextByKey = useMemo(() => {
    const messages: Record<string, string | undefined> = {};

    if (!travelOrigin) {
      return messages;
    }

    for (const session of travelSessions) {
      if (session.walk_in || !session.location) {
        messages[session.client_key] = undefined;
        continue;
      }

      const roadDistance = sessionRoadDistances[session.client_key];
      if (!roadDistance) {
        messages[session.client_key] = undefined;
        continue;
      }

      if (roadDistance.status === "loading") {
        messages[session.client_key] = t.calculatingDistance;
        continue;
      }

      if (roadDistance.status === "error") {
        messages[session.client_key] = t.distanceUnavailable;
        continue;
      }

      messages[session.client_key] = format(t.distanceAway, {
        distance: formatRoadDistance(roadDistance.distanceKm ?? 0),
      });
    }

    return messages;
  }, [travelSessions, sessionRoadDistances, travelOrigin, t, format]);

  const draftLocationHelperText =
    sessionLocationHelperTextByKey[DRAFT_SESSION_KEY];

  const currentStyleSessionIndex = Math.min(
    styleSessionIndex,
    Math.max(sessions.length - 1, 0)
  );
  const currentStyleSession = sessions[currentStyleSessionIndex];

  function showStyleSession(index: number) {
    stepDirectionRef.current = index > currentStyleSessionIndex ? 1 : -1;
    setStyleSessionIndex(index);
    stepScrollRef.current?.scrollTo({ top: 0 });
  }

  async function confirmChosenStarts(scheduled: SessionForm[] = sessions) {
    if (slotMode) {
      const clash = scheduled.some((session) =>
        isSlotTaken(
          session.date,
          session.time_slot,
          bookedSlots,
          scheduled.filter((other) => other.client_key !== session.client_key)
        )
      );
      if (clash) {
        setScheduleNotice("That time is no longer available. Choose another time.");
        setStep("datetime");
        return false;
      }
      return true;
    }
    if (!selectedPackageId) return true;
    for (const session of scheduled) {
      const dateKey = toDateKey(session.date);
      const response = await fetch(
        `/api/client/${encodeURIComponent(client)}/availability`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            eventId: selectedPackageId,
            sessionOrder: session.order,
            styleId: styleVariantBySessionKey[session.client_key] ?? undefined,
            date: dateKey,
            ...(session.walk_in
              ? { walkIn: true }
              : session.location
                ? { location: session.location }
                : {}),
            ownSessions: scheduled
              .filter((other) => other.client_key !== session.client_key)
              .map((other) => ({
                date: toDateKey(other.date),
                startTime: other.time_slot.startTime,
                ...(other.ready_by ? { readyBy: other.ready_by } : {}),
                sessionOrder: other.order,
                styleId: styleVariantBySessionKey[other.client_key] ?? undefined,
                ...(other.walk_in
                  ? { walkIn: true }
                  : other.location
                    ? { location: other.location }
                    : {}),
              })),
          }),
        }
      );
      if (!response.ok) {
        setScheduleNotice("That time is no longer available. Choose another time.");
        setStep("datetime");
        return false;
      }
      const data = (await response.json()) as {
        readyBy?: Array<{
          time: string;
          startTime: string;
          available: boolean;
          travel: "ok" | "tight" | "unknown";
        }>;
      };
      const sameTime = data.readyBy?.find(
        (option) => option.time === session.ready_by
      );
      const match = sameTime?.available ? sameTime : undefined;
      if (!match) {
        setScheduleNotice(
          "That time is no longer available. Choose another time."
        );
        setStep("datetime");
        return false;
      }
      if (match.startTime !== session.time_slot.startTime) {
        setSessions((current) =>
          current.map((item) =>
            item.client_key === session.client_key
              ? {
                  ...item,
                  time_slot: { startTime: match.startTime, endTime: match.time },
                }
              : item
          )
        );
      }
    }
    return true;
  }

  function hasStyleDurationOverride(scheduled: SessionForm[] = sessions) {
    return scheduled.some((session) => {
      const variantId = styleVariantBySessionKey[session.client_key];
      if (!variantId) return false;
      const found = resolveStyleVariant(variantId, offeredStyles);
      return found?.durationMinutes != null;
    });
  }

  async function leaveDatetime(scheduled: SessionForm[]) {
    if (slotMode) {
      const open = await confirmChosenStarts(scheduled);
      if (!open) return;
    }
    goToNextStep();
  }

  function handleDatetimeNext() {
    if (unservedRegion) {
      setUnservedDialogOpen(true);
      return;
    }
    if (outOfStateCheck.status === "ready" && outOfStateCheck.outOfState) {
      pendingDatetimeActionRef.current = "next";
      setAccommodationDialogOpen(true);
      return;
    }
    void leaveDatetime(sessions);
  }

  async function goToNextStep() {
    if (advancingStep) return;
    if (
      step === "style" &&
      currentStyleSessionIndex >= sessions.length - 1 &&
      !slotMode &&
      hasStyleDurationOverride()
    ) {
      setAdvancingStep(true);
      try {
        const open = await confirmChosenStarts();
        if (!open) return;
      } finally {
        setAdvancingStep(false);
      }
    }
    stepDirectionRef.current = 1;
    if (step === "style" && currentStyleSessionIndex < sessions.length - 1) {
      showStyleSession(currentStyleSessionIndex + 1);
      return;
    }
    const index = stepOrder.indexOf(step);
    if (index < stepOrder.length - 1) {
      const next = stepOrder[index + 1];
      if (next === "style") setStyleSessionIndex(0);
      setStep(next);
    }
  }

  async function startBooking() {
    if (bookNowPending) return;
    if (catalogLoadedRef.current) {
      goToNextStep();
      return;
    }

    setBookNowPending(true);
    setBookNowError(null);
    try {
      const response = await fetch(
        `/api/client/${encodeURIComponent(client)}/catalog`
      );
      if (!response.ok) throw new Error(`Status ${response.status}`);
      applyCatalog((await response.json()) as Parameters<typeof applyCatalog>[0]);
      catalogLoadedRef.current = true;
      goToNextStep();
    } catch (error) {
      console.error(error);
      setBookNowError(t.somethingWentWrong);
    } finally {
      setBookNowPending(false);
    }
  }

  function goToPreviousStep() {
    stepDirectionRef.current = -1;
    if (step === "style" && currentStyleSessionIndex > 0) {
      showStyleSession(currentStyleSessionIndex - 1);
      return;
    }
    const index = stepOrder.indexOf(step);
    if (index > 0) {
      const previous = stepOrder[index - 1];
      if (previous === "style") {
        setStyleSessionIndex(Math.max(sessions.length - 1, 0));
      }
      setStep(previous);
    }
  }

  /** Sequential so the server appends each URL; a failed photo doesn't block the booking. */
  async function uploadMoodboard(bookingId: string) {
    for (let memberIndex = 0; memberIndex < party.length; memberIndex++) {
      for (const photo of party[memberIndex].moodboard) {
        try {
          const formData = new FormData();
          formData.append("file", photo.file);
          formData.append("client", client);
          formData.append("memberIndex", String(memberIndex));
          const response = await fetch(
            `/api/bookings/${encodeURIComponent(bookingId)}/moodboard`,
            { method: "POST", body: formData }
          );
          if (!response.ok) {
            console.error("Moodboard upload failed:", await response.text());
          }
        } catch (error) {
          console.error("Moodboard upload failed:", error);
        }
      }
    }
  }

  async function handlePay(receipt?: File | null) {
    if (isPaying || !selectedPackageId || !allSessionsScheduled) {
      return;
    }

    if (
      !contact.country_code?.trim() ||
      !isValidPhoneNumber(contact.mobile ?? "")
    ) {
      setPaymentError(t.invalidPhone);
      return;
    }

    const paymentMethod = settings?.payment.method ?? "manual_transfer";
    const isManual = !requestMode && paymentMethod === "manual_transfer";

    if (isManual && !receipt) {
      setPaymentError(t.receiptRequired);
      return;
    }

    setIsPaying(true);
    setPaymentError(null);

    try {
      const bookingPayloadBody = {
        freelancerUsername: client,
        intent: "booking",
        contact: {
          ...contact,
          name: party[0]?.name.trim() || contact.name,
        },
        pax,
        party: party.map((member) => ({
          name: member.name.trim(),
          clientDetails: {
            instagram: member.instagram.trim() || undefined,
            answers: Object.entries(member.answers)
              .filter(([, answer]) => answer.trim())
              .map(([questionId, answer]) => ({ questionId, answer })),
          },
        })),
        packageIds: [selectedPackageId],
        ...(serviceRole ? { serviceRole } : {}),
        addOns: selectedAddOnItems,
        sessions: sessions.map((session) => {
          const variantId = styleVariantBySessionKey[session.client_key];
          const styleSelection =
            (chargeBy === "style" || showStyleStep) && variantId
              ? resolveStyleVariant(variantId, offeredStyles)
              : null;

          if (!styleSelection) {
            return { ...session, style: undefined };
          }

          const separatorIndex = styleSelection.id.lastIndexOf(":");
          const styleDocId = styleSelection.id.slice(0, separatorIndex);
          const variantOrder = Number.parseInt(
            styleSelection.id.slice(separatorIndex + 1),
            10
          );
          const overridePrice =
            styleDocId && !Number.isNaN(variantOrder)
              ? getStyleHotDatePrice(
                  hotDatePriceMap,
                  session.date,
                  styleDocId,
                  variantOrder
                )
              : undefined;

          return {
            ...session,
            style: {
              id: styleSelection.id,
              name: styleSelection.name,
              price: resolveEffectivePrice(
                styleSelection.price,
                overridePrice
              ),
              deposit: styleSelection.deposit,
              categoryName: styleSelection.categoryName,
            },
          };
        }),
        paymentOption: effectivePaymentOption,
      };

      let bookingResponse: Response;
      if (isManual && receipt) {
        const formData = new FormData();
        formData.append("payload", JSON.stringify(bookingPayloadBody));
        formData.append("receipt", receipt);
        bookingResponse = await fetch("/api/bookings", {
          method: "POST",
          body: formData,
        });
      } else {
        bookingResponse = await fetch("/api/bookings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(bookingPayloadBody),
        });
      }

      const bookingPayload: unknown = await bookingResponse.json();
      if (!bookingResponse.ok) {
        const isScheduleConflict =
          bookingResponse.status === 409 &&
          bookingPayload &&
          typeof bookingPayload === "object" &&
          "code" in bookingPayload &&
          bookingPayload.code === "schedule_conflict";

        if (isScheduleConflict) {
          const message = getErrorMessage(
            bookingPayload,
            "That time is no longer available. Please choose another time."
          );
          const targetSession = sessions[sessions.length - 1];
          if (targetSession) {
            setSessions((current) =>
              current.filter((item) => item.client_key !== targetSession.client_key)
            );
            setSelectedDate(targetSession.date);
            setDraftWalkIn(Boolean(targetSession.walk_in));
            setDraftLocation(targetSession.walk_in ? null : targetSession.location ?? null);
          }
          setReadyBy("");
          setPickedSlot(null);
          setScheduleNotice(message);
          setRequestDialogOpen(false);
          setStep("datetime");
          return;
        }

        throw new Error(getErrorMessage(bookingPayload, t.somethingWentWrong));
      }

      const bookingId =
        bookingPayload &&
        typeof bookingPayload === "object" &&
        "id" in bookingPayload &&
        typeof bookingPayload.id === "string"
          ? bookingPayload.id
          : null;

      if (!bookingId) {
        throw new Error(t.couldNotCreateBooking);
      }

      if (
        clientInfo?.moodboard &&
        party.some((member) => member.moodboard.length > 0)
      ) {
        await uploadMoodboard(bookingId);
      }

      const requiresCheckout =
        bookingPayload &&
        typeof bookingPayload === "object" &&
        "requiresCheckout" in bookingPayload &&
        bookingPayload.requiresCheckout === true;

      if (!requiresCheckout) {
        const status =
          bookingPayload &&
          typeof bookingPayload === "object" &&
          "status" in bookingPayload
            ? bookingPayload.status
            : null;
        window.location.href = withProfilePreviewParam(
          status === "requested"
            ? `/${client}/bookings/${bookingId}`
            : `/${client}/bookings/${bookingId}?payment=manual-submitted`
        );
        return;
      }

      const checkoutResponse = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId,
          freelancerUsername: client,
        }),
      });

      const checkoutPayload: unknown = await checkoutResponse.json();
      if (!checkoutResponse.ok) {
        throw new Error(getErrorMessage(checkoutPayload, t.somethingWentWrong));
      }

      if (
        checkoutPayload &&
        typeof checkoutPayload === "object" &&
        "url" in checkoutPayload &&
        typeof checkoutPayload.url === "string"
      ) {
        window.location.href = checkoutPayload.url;
        return;
      }

      throw new Error(t.couldNotStartCheckout);
    } catch (error) {
      setPaymentError(
        error instanceof Error ? error.message : t.paymentCouldNotStart
      );
    } finally {
      setIsPaying(false);
    }
  }

  return (
    <Preloader
      loading={loading || introHold}
      variant="curtain"
      position="fixed"
      duration={1400}
      respectReducedMotion
      ariaLabel={t.loadingProfile}
      className="flex h-full min-h-0 w-full flex-1 flex-col"
    >
    <div className="safe-area-top @container/client relative flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden">
      <Suspense fallback={null}>
        <ProfilePreviewBanner />
      </Suspense>
      <AnimatedFlow
        flowSpeed={0.9}
        distortionWarp={1.4}
        filmGrain={0.25}
        rotationAngle={120}
        className="pointer-events-none absolute inset-0 min-h-0"
      />
      <Suspense fallback={null}>
        <ClientPageLanguageSelector />
      </Suspense>
      <div className="relative z-10 flex min-h-0 w-full flex-1">
        {step !== "intro" && (
          <BookingSummaryPanel
            className="hidden @4xl/client:flex"
            user={user}
            eventName={selectedEvent?.name}
            sessions={sessions}
            styleBySessionKey={reviewStyleBySessionKey}
            styleLabel={usesLooks ? t.reviewLook : t.styleLabel}
            addOnNames={selectedAddOnItems.map((addOn) => addOn.name)}
            contactName={contact.name}
            totalRm={
              step === "review" || step === "t&c" || step === "payment"
                ? payableQuotation.totalRm
                : null
            }
          />
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {step !== "intro" && (
            <div className="relative z-20 flex w-full shrink-0 flex-col items-center px-6 pt-4">
              <div className="relative flex w-full max-w-md items-center">
                <Button
                  type="button"
                  variant="ghost"
                  size="lg"
                  className="relative z-10 -ml-2 text-muted-foreground hover:text-foreground"
                  onClick={goToPreviousStep}
                >
                  <ChevronLeftIcon />
                  {t.back}
                </Button>
              </div>
            </div>
          )}
          <div className="relative min-h-0 w-full flex-1">
          <div
            ref={stepScrollRef}
            className="absolute inset-0 overflow-y-auto overscroll-y-contain [overflow-anchor:none]"
            onPointerDown={onStepPointerDown}
            onPointerMove={onStepPointerMove}
            onPointerUp={onStepPointerUp}
            onPointerCancel={onStepPointerCancel}
          >
          {/* Padding lives on this inner wrapper, not the scroller. iPhone
              scrolls a padded overflow box when a button is tapped. */}
          <div
            className={cn(
              "flex min-h-full w-full flex-col items-center px-6 pb-16",
              // Clears the overlaid step indicator at rest. Scrolling carries
              // content under the glass instead of clipping it at the bar.
              step === "intro" ? "pt-16" : "pt-14"
            )}
          >
          {step === "intro" && loading && (
            <BookingLoadingState message={t.loadingProfile} />
          )}
          {step === "intro" && user && (
            <ClientProfile
              user={user}
              reviews={publicReviews}
              onBookNow={() => void startBooking()}
              bookNowPending={bookNowPending}
              bookNowError={bookNowError}
            />
          )}
          {step === "intro" && !user && !loading && (
            <p className="text-sm text-muted-foreground">{t.profileNotFound}</p>
          )}
          {step !== "intro" && (
          <StepSettle
            key={
              step === "style" ? `${step}-${currentStyleSessionIndex}` : step
            }
            direction={stepDirectionRef.current}
          >
          {step === "service" && (
            <div className="flex min-h-full flex-col items-center justify-center gap-6 px-6 py-16">
              <TextGenerateEffect
                key={`${locale}-service`}
                words={t.serviceQuestion}
                className="w-full max-w-md text-center text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50"
              />
              <div className="flex w-full max-w-md flex-col gap-3">
                {accountRoles.map((role) => (
                  <Button
                    key={role}
                    type="button"
                    size="lg"
                    variant={selectedService === role ? "default" : "outline"}
                    className="h-auto min-h-11 justify-center py-3 text-base"
                    onClick={() => {
                      if (role !== selectedService) {
                        setSelectedPackageId(null);
                        setStyleCategoryBySessionKey({});
                        setStyleVariantBySessionKey({});
                      }
                      setSelectedService(role);
                      goToNextStep();
                    }}
                  >
                    {roleLabel(role, t)}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {step === "name" && (
            <div className="relative flex w-full max-w-md flex-1 flex-col items-center justify-center">
              <div className="absolute bottom-[calc(50%+3rem)] flex w-full flex-col items-center px-6">
                <TextGenerateEffect
                  key={locale}
                  words={t.nameQuestion}
                  className="mb-6 w-full max-w-md text-center text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50"
                />
              </div>
              <div className="flex w-full flex-col items-end gap-12">
                <div className="relative max-w-full self-center">
                  <span
                    aria-hidden
                    className="invisible block whitespace-pre px-1 text-2xl font-medium tracking-tight"
                  >
                    {contact.name || t.namePlaceholder}
                  </span>
                  <input
                    type="text"
                    autoFocus
                    placeholder={t.namePlaceholder}
                    value={contact.name}
                    onChange={(e) => {
                      const name = e.target.value;
                      setContact({ ...contact, name });
                      updatePartyMember(0, { name });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && contact.name.trim()) {
                        e.preventDefault()
                        goToNextStep()
                      }
                    }}
                    className="absolute inset-0 w-full min-w-0 border-0 bg-transparent px-1 text-left text-2xl font-medium tracking-tight text-zinc-900 caret-zinc-900 outline-none placeholder:text-zinc-400 focus:ring-0 dark:text-zinc-50 dark:caret-zinc-50 dark:placeholder:text-zinc-500"
                  />
                </div>
                <Button
                  size="lg"
                  className="mr-4 bg-rose-800 text-white hover:bg-rose-800/90"
                  disabled={!contact.name.trim()}
                  onClick={goToNextStep}
                >
                  {t.next}
                  <ChevronRightIcon />
                </Button>
              </div>
            </div>
          )}
          {step === "events" && (
            <div className="flex w-full max-w-md flex-1 flex-col items-center justify-center">
              <h1 className="mb-4 max-w-md text-center text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
                {t.eventQuestion}
              </h1>
              <p className="mb-6 text-center text-sm text-zinc-600 dark:text-zinc-400">
                {t.eventHelper}
              </p>

              <div className="flex w-full flex-col items-end gap-4">
                {loading ? (
                  <BookingLoadingState
                    message={t.loadingPackages}
                    className="w-full py-10"
                  />
                ) : (
                  <div className="mx-auto w-full max-w-xs px-2">
                    <BookingPackagePicker
                      packages={packages}
                      selectedPackageId={selectedPackageId}
                      onPackageChange={setSelectedPackageId}
                    />
                  </div>
                )}
                <div className="mx-auto flex items-center gap-3">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="size-9 rounded-full bg-white/40"
                    disabled={pax <= 1}
                    aria-label={t.paxDecrease}
                    onClick={() => resizeParty(pax - 1)}
                  >
                    <MinusIcon className="size-4" />
                  </Button>
                  <span className="min-w-20 text-center text-sm font-medium tabular-nums text-foreground">
                    {format(t.paxCountLabel, { count: pax })}
                  </span>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="size-9 rounded-full bg-white/40"
                    disabled={pax >= MAX_BOOKING_PAX}
                    aria-label={t.paxIncrease}
                    onClick={() => resizeParty(pax + 1)}
                  >
                    <PlusIcon className="size-4" />
                  </Button>
                </div>
                <Button
                  size="lg"
                  className="mt-2 bg-rose-800 text-white hover:bg-rose-800/90"
                  disabled={!selectedEvent}
                  onClick={goToNextStep}
                >
                  {t.next}
                  <ChevronRightIcon />
                </Button>
              </div>
            </div>
          )}

          {step === "datetime" && (
            <div className="flex w-full max-w-md flex-1 flex-col items-center">
              <h1
                className={cn(
                  "max-w-md text-center text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50",
                  isSingleSessionEvent || allSessionsScheduled ? "mb-6" : "mb-2"
                )}
              >
                {nextSessionToSchedule
                  ? format(t.bookSession, { sessionName: nextSessionToSchedule.name })
                  : t.summary}
              </h1>
              {!isSingleSessionEvent && nextSessionToSchedule ? (
                <p className="mb-6 text-center text-sm text-zinc-600 dark:text-zinc-400">
                  {format(t.sessionsScheduledCount, {
                    scheduled: sessions.length,
                    total: eventSessions.length,
                  })}
                  {" · "}
                  {dayMode === "same_day" ? t.sameDayHint : t.differentDayHint}
                </p>
              ) : null}

              <div className="flex w-full flex-col items-end gap-4">
                {nextSessionToSchedule ? (
                  <WizardGlass className={cn(wizardCardClassName, "gap-0")}>
                    <CardContent className="flex flex-col items-center gap-4 pb-(--card-spacing) pt-1">
                      <Calendar
                        mode="single"
                        locale={dateFnsLocale}
                        selected={selectedDate}
                        onSelect={(date) => {
                          setSelectedDate(date);
                          setReadyBy("");
                          setPickedSlot(null);
                        }}
                        disabled={[
                          { before: new Date() },
                          (date) => slotMode && isDateFullyBooked(date),
                          (date) => isDateBlocked(date, blockedDateKeys),
                          (date) => isPastBookingWindow(date, bookingUntil),
                          (date) =>
                            !isDateAllowedForEvent(dayMode, date, scheduledDates),
                        ]}
                        endMonth={bookingCalendarEndMonth}
                        captionLayout="dropdown"
                        className="mx-auto p-0 [--cell-size:--spacing(10)] md:[--cell-size:--spacing(12)] [&_button[data-selected-single=true]]:bg-rose-800 [&_button[data-selected-single=true]]:text-white [&_button[data-selected-single=true]]:hover:bg-rose-800/90 [&_button[data-selected-single=true]]:hover:text-white"
                        classNames={{
                          today:
                            "rounded-(--cell-radius) bg-transparent data-[selected=true]:rounded-none [&_button]:bg-zinc-700 [&_button]:text-white [&_button]:hover:bg-zinc-700/90 [&_button]:hover:text-white",
                        }}
                      />
                    </CardContent>
                    {slotMode && selectedDate ? (
                      <CardFooter className="w-full flex-col items-stretch gap-3 border-t border-white/40 bg-transparent dark:border-white/15">
                        <p className="text-sm font-medium text-foreground">
                          {t.availableSlots}
                        </p>
                        <div className="grid grid-cols-2 gap-3">
                          {timeSlots.map((slot) => {
                            const slotTaken = isSlotTaken(
                              selectedDate,
                              slot,
                              bookedSlots,
                              sessions
                            );
                            const selected = isSlotSelected(slot);
                            return (
                              <Button
                                key={`${slot.startTime}-${slot.endTime}`}
                                type="button"
                                variant={selected ? "default" : "outline"}
                                size="lg"
                                aria-pressed={selected}
                                disabled={!selectedDate || slotTaken}
                                className={cn(
                                  "h-8 w-full",
                                  selected &&
                                    "bg-rose-800 text-white hover:bg-rose-800/90 hover:text-white",
                                  slotTaken && "opacity-50"
                                )}
                                onClick={() => {
                                  setPickedSlot(selected ? null : slot);
                                  if (!selected) setReadyBy("");
                                }}
                              >
                                {formatTimeSlot(slot)}
                              </Button>
                            );
                          })}
                        </div>
                        {selectedDateKey &&
                        timeSlots.every((slot) =>
                          isSlotTaken(selectedDate, slot, bookedSlots, sessions)
                        ) ? (
                          <p className="text-sm text-muted-foreground">
                            {t.allSlotsBooked}
                          </p>
                        ) : null}
                        {selectedTimeSlot ? (
                          <div className="flex flex-col gap-1.5 pt-1">
                            <Label htmlFor="ready-by" className="text-sm font-medium">
                              {t.readyByLabel}
                            </Label>
                            <Input
                              id="ready-by"
                              type="time"
                              value={readyBy}
                              onChange={(event) => setReadyBy(event.target.value)}
                              className="bg-white/50 dark:bg-white/10"
                            />
                            <p className="text-xs text-muted-foreground">
                              {t.readyByHelper}
                            </p>
                          </div>
                        ) : null}
                        {scheduleNotice ? (
                          <p className="text-sm text-destructive">{scheduleNotice}</p>
                        ) : null}
                      </CardFooter>
                    ) : null}
                    {!slotMode || selectedTimeSlot ? (
                      <CardFooter className="w-full flex-col items-stretch gap-3 border-t border-white/40 bg-transparent dark:border-white/15">
                        <div className="flex flex-col gap-1.5">
                          <Label className="text-sm font-medium">
                            {t.bookingLocation}
                          </Label>
                          <SessionLocationPicker
                            embedded
                            baseAddress={baseAddress}
                            walkInMode={selectedWalkInMode}
                            walkIn={draftWalkIn}
                            onWalkInChange={(value) => {
                              setDraftWalkIn(value);
                              if (value) setDraftLocation(null);
                            }}
                            location={draftLocation}
                            onLocationChange={(location) => {
                              setDraftWalkIn(false);
                              setDraftLocation(location);
                            }}
                            helperText={draftLocationHelperText}
                            showSameLocationToggle={eventSessions.length > 1}
                            sameLocationForAll={sameLocationForAll}
                            onSameLocationForAllChange={(value) => {
                              setSameLocationForAll(value);
                              if (value) {
                                const previous = sessions[0];
                                if (!previous) return;
                                setDraftWalkIn(previous.walk_in === true);
                                setDraftLocation(
                                  previous.walk_in
                                    ? null
                                    : previous.location ?? null
                                );
                                return;
                              }
                              if (sessions.length > 0) {
                                setDraftLocation(null);
                                setDraftWalkIn(selectedWalkInMode === "only");
                              }
                            }}
                          />
                        </div>
                        {regionMessage ? (
                          <p
                            className={cn(
                              "text-sm",
                              regionMessage.isError
                                ? "text-destructive"
                                : "text-muted-foreground"
                            )}
                          >
                            {regionMessage.text}
                          </p>
                        ) : null}
                      </CardFooter>
                    ) : null}
                    {!slotMode && draftLocationSet ? (
                      <CardFooter className="w-full flex-col items-stretch gap-3 border-t border-white/40 bg-transparent dark:border-white/15">
                        <div className="flex flex-col gap-1.5">
                          <Label className="text-sm font-medium">{t.readyByLabel}</Label>
                          <Popover open={readyByOpen} onOpenChange={setReadyByOpen}>
                            <PopoverTrigger asChild>
                              <button
                                type="button"
                                disabled={!selectedDate || readyByLoading}
                                className="flex h-10 w-full items-center justify-between rounded-md border border-input bg-white/50 px-3 text-left text-sm disabled:opacity-50 dark:bg-white/10"
                              >
                                <span className={readyBy ? "text-foreground" : "text-muted-foreground"}>
                                  {readyByLoading
                                    ? t.readyByChecking
                                    : !selectedDate
                                      ? t.readyByPlaceholder
                                      : readyBy || t.readyByPlaceholder}
                                </span>
                                {readyByLoading ? (
                                  <Loader2Icon
                                    className="size-4 animate-spin text-muted-foreground"
                                    aria-hidden
                                  />
                                ) : (
                                  <ChevronDownIcon className="size-4 text-muted-foreground" />
                                )}
                              </button>
                            </PopoverTrigger>
                            <PopoverContent
                              align="start"
                              className="max-h-64 w-(--radix-popover-trigger-width) gap-0 overflow-y-auto p-1"
                            >
                              {readyByOptions.length === 0 ? (
                                <p className="px-2 py-1.5 text-sm text-muted-foreground">
                                  {t.allSlotsBooked}
                                </p>
                              ) : (
                                readyByOptions.map((option) => (
                                  <button
                                    key={option.time}
                                    type="button"
                                    disabled={!option.available}
                                    className={cn(
                                      "flex w-full items-center justify-between rounded-md px-2 py-1.5 text-sm",
                                      option.available
                                        ? "hover:bg-accent"
                                        : "cursor-not-allowed text-muted-foreground",
                                      option.time === readyBy &&
                                        option.available &&
                                        "bg-rose-800 text-white hover:bg-rose-800"
                                    )}
                                    onClick={() => {
                                      setReadyBy(option.time);
                                      setReadyByOpen(false);
                                    }}
                                  >
                                    <span>{option.time}</span>
                                    {option.available ? null : (
                                      <span className="text-xs">{t.readyByUnavailable}</span>
                                    )}
                                  </button>
                                ))
                              )}
                            </PopoverContent>
                          </Popover>
                          <p className="text-xs text-muted-foreground">{t.readyByHelper}</p>
                          {chosenReadyBy ? (
                            <p className="pt-0.5 text-xs text-muted-foreground">
                              {format(t.estimatedArrival, {
                                role: (serviceRole
                                  ? roleLabel(serviceRole, t)
                                  : rolesLabel(user, t) ?? t.stylist
                                ).toLowerCase(),
                              })}
                              :{" "}
                              <span className="font-medium text-foreground">
                                {chosenReadyBy.startTime}
                              </span>
                            </p>
                          ) : null}
                        </div>
                        {selectedDateKey &&
                        !readyByLoading &&
                        readyByOptions.length > 0 &&
                        readyByOptions.every((option) => !option.available) ? (
                          <p className="text-sm text-muted-foreground">{t.allSlotsBooked}</p>
                        ) : null}
                        {scheduleNotice ? (
                          <p className="text-sm text-destructive">{scheduleNotice}</p>
                        ) : null}
                      </CardFooter>
                    ) : null}
                  </WizardGlass>
                ) : (
                  <div className="w-full space-y-2">
                    <BookingSessionList
                      sessions={sessions}
                      onRemove={handleRemoveSession}
                      showLocation
                      frosted
                    />
                  </div>
                )}

                <div className="flex w-full justify-end gap-2">
                  {nextSessionToSchedule ? (
                    <Button
                      type="button"
                      size="lg"
                      className="bg-rose-800 text-white hover:bg-rose-800/90"
                      disabled={
                        !selectedTimeSlot ||
                        !readyBy ||
                        selectionTaken ||
                        !draftLocationSet ||
                        !draftDistanceReady ||
                        (!regionReady && !unservedRegion) ||
                        unservedCheck.status === "loading" ||
                        outOfStateCheck.status === "loading"
                      }
                      onClick={handleAddSession}
                    >
                      {format(t.addSession, {
                        sessionName: nextSessionToSchedule.name,
                      })}
                      <ChevronRightIcon />
                    </Button>
                  ) : (
                    <Button
                      size="lg"
                      className="bg-rose-800 text-white hover:bg-rose-800/90"
                      disabled={
                        advancingStep ||
                        !allSessionsScheduled ||
                        !allDistancesReady ||
                        (!regionReady && !unservedRegion) ||
                        unservedCheck.status === "loading" ||
                        outOfStateCheck.status === "loading"
                      }
                      onClick={handleDatetimeNext}
                    >
                      {advancingStep ||
                      !allDistancesReady ||
                      unservedCheck.status === "loading" ||
                      outOfStateCheck.status === "loading" ? (
                        <Spinner />
                      ) : null}
                      {t.next}
                      <ChevronRightIcon />
                    </Button>
                  )}
                </div>
              </div>

              <AlertDialog
                open={accommodationDialogOpen}
                onOpenChange={setAccommodationDialogOpen}
              >
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t.accommodationTitle}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {format(t.accommodationDescription, {
                        state: baseRegion ? getRegionLabel(baseRegion) : "",
                        role: (rolesLabel(user, t) ?? "stylist").toLowerCase(),
                      })}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t.accommodationCancel}</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={() => {
                        setAccommodationDialogOpen(false);
                        const action = pendingDatetimeActionRef.current;
                        pendingDatetimeActionRef.current = null;
                        if (action === "add") {
                          const nextSessions = commitDraftSession();
                          if (!nextSessions) return;
                          timeScrollLockRef.current = null;
                          releaseScrollPinRef.current?.();
                          scrollDatetimeAfterAddRef.current = true;
                          return;
                        }
                        void leaveDatetime(sessions);
                      }}
                    >
                      {t.accommodationAgree}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>

              <AlertDialog
                open={unservedDialogOpen}
                onOpenChange={setUnservedDialogOpen}
              >
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t.unservedRegionTitle}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {format(t.unservedRegionDescription, {
                        state: unservedRegion ? getRegionLabel(unservedRegion) : "",
                      })}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogAction onClick={() => setUnservedDialogOpen(false)}>
                      {t.accommodationCancel}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          )}
          {step === "style" && (
            <div className="flex w-full max-w-md flex-1 flex-col items-center justify-center">
              <h1 className="mb-4 max-w-md text-center text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
                {styleText.choose}
              </h1>
              <p className="mb-6 text-center text-sm text-zinc-600 dark:text-zinc-400">
                {styleText.helper}
              </p>
              <div className="flex w-full flex-col items-end gap-4">
                {currentStyleSession ? (
                  <div
                    key={currentStyleSession.client_key}
                    className="mx-auto flex w-full max-w-sm flex-col gap-3 px-2"
                  >
                    {sessions.length > 1 ? (
                      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        {format(t.sessionOfTotal, {
                          current: currentStyleSessionIndex + 1,
                          total: sessions.length,
                        })}
                      </p>
                    ) : null}
                    <p className="text-sm font-medium text-foreground">
                      {format(styleText.forSession, {
                        sessionName: currentStyleSession.name,
                      })}
                    </p>
                    <BookingStylePicker
                      layout={usesLooks ? "rows" : "carousel"}
                      categories={styleCategories}
                      emptyMessage={styleText.noneAvailable}
                      selectedCategoryId={
                        styleCategoryBySessionKey[currentStyleSession.client_key] ??
                        null
                      }
                      selectedVariantId={
                        styleVariantBySessionKey[currentStyleSession.client_key] ??
                        null
                      }
                      onCategoryChange={(categoryId) =>
                        setStyleCategoryBySessionKey((current) => ({
                          ...current,
                          [currentStyleSession.client_key]: categoryId,
                        }))
                      }
                      onVariantChange={(variantId) =>
                        setStyleVariantBySessionKey((current) => ({
                          ...current,
                          [currentStyleSession.client_key]: variantId,
                        }))
                      }
                    />
                  </div>
                ) : null}
                <div className="flex w-full justify-end">
                  <Button
                    size="lg"
                    className="bg-rose-800 text-white hover:bg-rose-800/90"
                    disabled={
                      advancingStep ||
                      (currentStyleSessionIndex < sessions.length - 1
                        ? !currentStyleSession ||
                          !styleVariantBySessionKey[currentStyleSession.client_key]
                        : !allSessionsStyled)
                    }
                    onClick={goToNextStep}
                  >
                    {advancingStep ? <Spinner /> : null}
                    {t.next}
                    <ChevronRightIcon />
                  </Button>
                </div>
              </div>
            </div>
          )}
          {step === "addons" && (
            <div className="flex w-full max-w-md flex-1 flex-col items-center justify-center">
              <h1 className="mb-4 max-w-md text-center text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
                {t.addOnsTitle}
              </h1>
              <p className="mb-6 text-center text-sm text-zinc-600 dark:text-zinc-400">
                {t.addOnsHelper}
              </p>
              <div className="flex w-full flex-col items-end gap-4">
                <div className="mx-auto w-full max-w-xs px-2">
                  <BookingAddOnPicker
                    addOns={
                      includeProcessingFee
                        ? addOnOptions.map((addOn) => ({
                            ...addOn,
                            price: withClientFeesRm(addOn.price, false),
                          }))
                        : addOnOptions
                    }
                    selectedAddOnIds={selectedAddOnIds}
                    onSelectionChange={setSelectedAddOnIds}
                    showPrices={settings?.show_add_on_prices !== false}
                  />
                </div>
                <div className="mt-4 flex items-center gap-2">
                  <Button
                    size="lg"
                    variant="outline"
                    className="bg-white text-zinc-500 hover:bg-zinc-100 hover:text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-700 dark:hover:text-zinc-300"
                    onClick={goToNextStep}
                  >
                    {t.skip}
                  </Button>
                  <Button
                    size="lg"
                    className="bg-rose-800 text-white hover:bg-rose-800/90"
                    onClick={goToNextStep}
                  >
                    {t.next}
                    <ChevronRightIcon />
                  </Button>
                </div>
              </div>
            </div>
          )}
          {step === "details" && (
            <div className="flex w-full max-w-md flex-1 flex-col items-center justify-center pb-24">
              <TextGenerateEffect
                  key={locale}
                  words={t.almostThere}
                  className="mb-6 w-full max-w-md text-center text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50"
                />
              <div className="flex w-full flex-col items-end gap-4">
                <BookingContactForm value={contact} onChange={setContact} />
                {party.map((member, index) => (
                  <BookingClientInfoForm
                    key={index}
                    clientInfo={clientInfo}
                    title={
                      pax <= 1
                        ? undefined
                        : index === 0
                          ? t.partyYou
                          : format(t.partyGuest, { n: index + 1 })
                    }
                    name={member.name}
                    onNameChange={(name) => updatePartyMember(index, { name })}
                    namePlaceholder={
                      index === 0 ? t.namePlaceholder : format(t.partyGuest, { n: index + 1 })
                    }
                    instagram={member.instagram}
                    onInstagramChange={(instagram) =>
                      updatePartyMember(index, { instagram })
                    }
                    answers={member.answers}
                    onAnswersChange={(answers) =>
                      updatePartyMember(index, { answers })
                    }
                    moodboard={member.moodboard}
                    onMoodboardChange={(moodboard) =>
                      updatePartyMember(index, { moodboard })
                    }
                    idPrefix={`party-${index}`}
                  />
                ))}
                <Button
                  size="lg"
                  className="mt-2 bg-rose-800 text-white hover:bg-rose-800/90"
                  disabled={!contactDetailsValid}
                  onClick={() => setPhoneConfirmOpen(true)}
                >
                  {t.next}
                  <ChevronRightIcon />
                </Button>
              </div>
              <AlertDialog
                open={phoneConfirmOpen}
                onOpenChange={setPhoneConfirmOpen}
              >
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t.phoneConfirmTitle}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {t.phoneConfirmDescription}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <p className="text-center text-base font-medium tracking-wide text-foreground sm:text-left">
                    {`${contact.country_code || "+60"} ${contact.mobile?.trim() ?? ""}`.trim()}
                  </p>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t.phoneConfirmCancel}</AlertDialogCancel>
                    <AlertDialogAction
                      disabled={!isValidPhoneNumber(contact.mobile ?? "")}
                      onClick={() => {
                        if (!isValidPhoneNumber(contact.mobile ?? "")) return;
                        setPhoneConfirmOpen(false);
                        goToNextStep();
                      }}
                    >
                      {t.phoneConfirmConfirm}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          )}
          {step === "review" && (
            <div className="flex w-full max-w-md flex-1 flex-col items-center">
              <h1 className="mb-4 max-w-md text-center text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
                {t.reviewBookingTitle}
              </h1>
              <div className="flex w-full flex-col items-end gap-4">
                <BookingReviewDetails
                  eventName={selectedEvent?.name}
                  sessions={sessions}
                  styleBySessionKey={reviewStyleBySessionKey}
                  styleLabel={usesLooks ? t.reviewLook : t.styleLabel}
                  addOnNames={selectedAddOnItems.map((addOn) => addOn.name)}
                  contact={{
                    ...contact,
                    name: party[0]?.name.trim() || contact.name,
                  }}
                  clientInfo={clientInfo}
                  party={party.map((member) => ({
                    name: member.name,
                    instagram: member.instagram,
                    answers: member.answers,
                    moodboard: member.moodboard,
                  }))}
                />
                <BookingQuotation
                  quotation={payableQuotation}
                  companyName={settings?.invoice.company_name}
                  balanceDueBeforeDays={balanceDueBeforeDays}
                  paymentOption={effectivePaymentOption}
                  showMorningCallPrice={showsMorningCallPrice(
                    settings?.morning_call
                  )}
                  showTravelFee={showsTravelFee(settings?.travel)}
                />
                <Button
                  size="lg"
                  className="bg-rose-800 text-white hover:bg-rose-800/90"
                  onClick={goToNextStep}
                >
                  {t.next}
                  <ChevronRightIcon />
                </Button>
              </div>
            </div>
          )}
          {step === "t&c" && (
            <div className="flex w-full max-w-md flex-1 flex-col items-center">
              <h1 className="mb-4 max-w-md text-center text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
                {t.termsTitle}
              </h1>
              <div className="flex w-full flex-col items-end gap-4">
                <WizardGlass className={cn(wizardCardClassName, "min-h-128")}>
                  <CardContent className="flex flex-col gap-4 pt-(--card-spacing)">
                    <div className="max-h-96 overflow-y-auto rounded-md border border-white/40 bg-white/20 p-3 dark:border-white/15 dark:bg-white/5">
                      <p className="whitespace-pre-line text-xs text-muted-foreground">
                        {settings?.invoice.terms_and_conditions ??
                          t.noTermsAvailable}
                      </p>
                    </div>
                    <label className="flex cursor-pointer items-start gap-2 text-sm text-foreground">
                      <input
                        type="checkbox"
                        checked={termsAccepted}
                        onChange={(event) => setTermsAccepted(event.target.checked)}
                        className="mt-0.5 size-4 shrink-0 rounded border-border accent-rose-800"
                      />
                      <span>{t.agreeCheckbox}</span>
                    </label>
                  </CardContent>
                </WizardGlass>
                {requestMode ? (
                  <Button
                    size="lg"
                    className="bg-rose-800 text-white hover:bg-rose-800/90"
                    disabled={!termsAccepted}
                    onClick={() => {
                      setPaymentError(null);
                      setRequestDialogOpen(true);
                    }}
                  >
                    {t.requestBooking}
                    <ChevronRightIcon />
                  </Button>
                ) : (
                  <Button
                    size="lg"
                    className="bg-rose-800 text-white hover:bg-rose-800/90"
                    disabled={!termsAccepted}
                    onClick={goToNextStep}
                  >
                    {t.agreeContinue}
                    <ChevronRightIcon />
                  </Button>
                )}
              </div>
              <AlertDialog
                open={requestDialogOpen}
                onOpenChange={(open) => {
                  if (!isPaying) setRequestDialogOpen(open);
                }}
              >
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t.requestDialogTitle}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {format(t.requestDialogBody, {
                        name: user?.name?.trim() || t.stylist,
                        email: contact.email.trim(),
                      })}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  {paymentError && (
                    <p className="text-sm text-destructive" role="alert">
                      {paymentError}
                    </p>
                  )}
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={isPaying}>
                      {t.requestDialogCancel}
                    </AlertDialogCancel>
                    <AlertDialogAction
                      disabled={isPaying}
                      onClick={(event) => {
                        event.preventDefault();
                        void handlePay();
                      }}
                    >
                      {isPaying ? t.sendingRequest : t.requestDialogConfirm}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          )}
          {step === "payment" && (
            <div className="flex w-full max-w-md flex-1 flex-col items-center">
              <h1 className="mb-4 max-w-md text-center text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
                {effectivePaymentOption === "full"
                  ? t.payInFull
                  : t.choosePayment}
              </h1>
              <p className="mb-6 text-center text-sm text-zinc-600 dark:text-zinc-400">
                {mustPayFull
                  ? format(t.sessionWithinDays, { days: balanceDueBeforeDays })
                  : (settings?.payment.method ?? "manual_transfer") ===
                      "manual_transfer"
                    ? t.paymentManualSecure
                    : t.paymentSecure}
              </p>
              <div className="flex w-full flex-col items-end gap-4">
                {!mustPayFull && quotation.depositRm > 0 && (
                  <div
                    className="flex w-full flex-col gap-2"
                    role="radiogroup"
                    aria-label={t.paymentOptionLabel}
                  >
                    <WizardChoice
                      selected={effectivePaymentOption === "full"}
                      role="radio"
                      aria-checked={effectivePaymentOption === "full"}
                      onClick={() => setPaymentOption("full")}
                      className="flex w-full flex-col items-start gap-0.5 px-3 py-3 text-left text-sm"
                    >
                      <span className="font-medium">
                        {format(t.payFullOption, {
                          amount: formatRm(
                            applyPaymentOption(quotation, "full").totalRm
                          ),
                        })}
                      </span>
                      <span
                        className={cn(
                          "text-xs",
                          effectivePaymentOption === "full"
                            ? "text-white/80"
                            : "text-muted-foreground"
                        )}
                      >
                        {t.noBalanceLater}
                      </span>
                    </WizardChoice>
                    <WizardChoice
                      selected={effectivePaymentOption === "deposit"}
                      role="radio"
                      aria-checked={effectivePaymentOption === "deposit"}
                      onClick={() => setPaymentOption("deposit")}
                      className="flex w-full flex-col items-start gap-0.5 px-3 py-3 text-left text-sm"
                    >
                      <span className="font-medium">
                        {format(t.payDepositOption, {
                          amount: formatRm(quotation.depositRm),
                        })}
                      </span>
                      <span
                        className={cn(
                          "text-xs",
                          effectivePaymentOption === "deposit"
                            ? "text-white/80"
                            : "text-muted-foreground"
                        )}
                      >
                        {format(t.balanceDue, {
                          amount: formatRm(quotation.balanceRm),
                          days: balanceDueBeforeDays,
                        })}
                      </span>
                    </WizardChoice>
                  </div>
                )}
                <BookingQuotation
                  quotation={payableQuotation}
                  sessions={sessions}
                  companyName={settings?.invoice.company_name}
                  balanceDueBeforeDays={balanceDueBeforeDays}
                  paymentOption={effectivePaymentOption}
                  showMorningCallPrice={showsMorningCallPrice(
                    settings?.morning_call
                  )}
                  showTravelFee={showsTravelFee(settings?.travel)}
                />
                {(settings?.payment.method ?? "manual_transfer") ===
                "manual_transfer" ? (
                  manualTransfer ? (
                    <ManualPaymentStep
                      amountLabel={format(t.transferAmountDue, {
                        amount: formatRm(
                          effectivePaymentOption === "full"
                            ? payableQuotation.totalRm
                            : payableQuotation.depositRm
                        ),
                      })}
                      submitLabel={t.submitReceipt}
                      submittingLabel={t.submittingReceipt}
                      isSubmitting={isPaying}
                      error={paymentError}
                      transfer={manualTransfer}
                      onSubmit={(file) => void handlePay(file)}
                    />
                  ) : (
                    <p className="w-full text-sm text-destructive" role="alert">
                      This stylist has not set up payment details yet. Please
                      contact them to complete your booking.
                    </p>
                  )
                ) : (
                  <>
                    {paymentError && (
                      <p className="w-full text-sm text-destructive" role="alert">
                        {paymentError}
                      </p>
                    )}
                    <Button
                      size="lg"
                      className="h-11 w-full bg-rose-800 text-white hover:bg-rose-800/90"
                      disabled={isPaying || payableQuotation.depositRm <= 0}
                      onClick={() => void handlePay()}
                    >
                      {isPaying
                        ? t.redirectingStripe
                        : effectivePaymentOption === "full"
                          ? format(t.payNow, {
                              amount: formatRm(payableQuotation.depositRm),
                            })
                          : format(t.payDepositNow, {
                              amount: formatRm(payableQuotation.depositRm),
                            })}
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}
          </StepSettle>
          )}
          </div>
          </div>
          {step !== "intro" && step !== "service" && (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-20 px-6 pt-3">
              <BookingStepBar scrolled={stepsScrolled}>
                <Stepper value={progressValue} className="w-full px-4 sm:px-8">
                  <StepperNav className="gap-2 sm:gap-4">
                    {progressSteps.map((progressStep, index) => (
                      <StepperItem
                        key={progressStep.key}
                        step={index + 1}
                        className="relative flex-1 items-start"
                      >
                        <StepperTrigger
                          className="pointer-events-none flex grow flex-col items-start justify-center gap-2"
                          tabIndex={-1}
                        >
                          <StepperIndicator className="h-1 w-full rounded-full bg-rose-200 data-[state=active]:bg-rose-800 data-[state=completed]:bg-rose-800">
                            <span className="sr-only">{index + 1}</span>
                          </StepperIndicator>
                          <StepperTitle className="text-start text-[10px] font-semibold leading-tight group-data-[state=inactive]/step:text-muted-foreground sm:text-xs">
                            {progressStep.key === "style"
                              ? styleText.step
                              : progressStep.key === "payment" && requestMode
                                ? t.stepRequest
                                : t[progressStep.titleKey]}
                          </StepperTitle>
                        </StepperTrigger>
                      </StepperItem>
                    ))}
                  </StepperNav>
                </Stepper>
              </BookingStepBar>
            </div>
          )}
          </div>
        </div>
      </div>
      {step !== "intro" &&
      whatsappUrl &&
      user &&
      settings?.show_whatsapp_button !== false ? (
        <DraggableWhatsAppButton
          href={whatsappUrl}
          name={user.name?.trim() || user.username || t.stylist}
          role={rolesLabel(user, t) ?? t.stylist}
        />
      ) : null}
    </div>
    </Preloader>
  );
}