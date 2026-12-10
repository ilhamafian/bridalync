import type {
  AddOnCatalogItem,
  BookingFormTravel,
  PackageCatalogItem,
  StyleCatalogItem,
} from "@/components/booking/BookingForm";
import type { DashboardHomeProps } from "@/components/dashboard/DashboardHome";
import type { PaymentsPageProps } from "@/components/dashboard/payments/PaymentsPage";
import type {
  AddOnItem,
  PackageItem,
  StyleItem,
} from "@/components/PackagesManager";
import type { ProfileItem } from "@/components/profile/ProfileManager";
import type { SettingsItem } from "@/components/SettingsManager";
import type { Address } from "@/schemas/addressSchema";
import type { PublicHotDate } from "@/schemas/hotDateSchema";
import type { DashboardReview } from "@/schemas/reviewSchema";
import type { MorningCallSetting, TimeSlot } from "@/schemas/settingSchema";
import type { SchedulingMode } from "@/schemas/userSchema";
import type { StyleImageItem } from "@/schemas/styleImageSchema";
import type { NotificationReadState } from "@/utils/activity";
import type { SerializedBooking } from "@/utils/booking/serializeBooking";

export type DashboardSection =
  | "home"
  | "payments"
  | "notifications"
  | "bookings"
  | "booking-details"
  | "booking-form"
  | "blocked"
  | "block-dates"
  | "block-slots"
  | "hot-dates"
  | "hot-dates-new"
  | "booking-period"
  | "settings"
  | "settings-category"
  | "profile"
  | "profile-reviews";

export const SETTINGS_CATEGORIES = [
  "pricing-model",
  "time-slots",
  "events",
  "travel-fee",
  "client-info",
  "booking-requests",
  "payment-method",
  "invoice",
  "messages",
  "google-calendar",
  "navigation",
  "theme",
  "notifications",
  "password",
  "delete-account",
] as const;

export type SettingsCategory = (typeof SETTINGS_CATEGORIES)[number];

/** Sections reachable from the bottom navbar; these show the top header. */
export const NAVBAR_SECTIONS: readonly DashboardSection[] = [
  "home",
  "payments",
  "settings",
  "profile",
];

/** Sections rendered in a narrow centered column on tablet/desktop; the rest are wide. */
export const NARROW_SECTIONS: readonly DashboardSection[] = [
  "notifications",
  "blocked",
  "hot-dates",
  "booking-form",
  "profile-reviews",
];

export type DashboardData = {
  /** Ready-by scheduling, or listed time slots. Missing accounts are slots. */
  scheduling: SchedulingMode;
  home: DashboardHomeProps;
  payments: PaymentsPageProps;
  bookings: {
    initialBookings: SerializedBooking[];
    packages: PackageCatalogItem[];
    styles: StyleCatalogItem[];
    addOns: AddOnCatalogItem[];
    chargeBy: "package" | "style";
    timeSlots: TimeSlot[];
    morningCall: MorningCallSetting | null;
    travel: BookingFormTravel | null;
    baseLocation: Address | null;
  };
  packages: {
    initialPackages: PackageItem[];
    initialStyles: StyleItem[];
    initialStyleImages: StyleImageItem[];
    initialAddOns: AddOnItem[];
    chargeBy: "package" | "style";
    showAddOnPrices: boolean;
  };
  settings: {
    initialSettings: SettingsItem;
    isStripeConnected: boolean;
    hasStripeAccount: boolean;
    /** Name used for `{business_name}` in message templates. */
    freelancerName: string;
  };
  profile: {
    initialProfile: ProfileItem;
    initialReviews: DashboardReview[];
    appUrl: string | null;
  };
  blocked: {
    dates: BlockedDateItem[];
    slots: BlockedSlotItem[];
    timeBlocks: TimeBlockItem[];
  };
  hotDates: HotDateItem[];
  /** Last date (YYYY-MM-DD, inclusive) clients can book. */
  bookingUntil: string;
  notifications: NotificationReadState;
};

export type HotDateItem = PublicHotDate;

export type BlockedDateItem = {
  /** YYYY-MM-DD */
  date: string;
  createdAt: string | null;
};

export type BlockedSlotItem = {
  /** YYYY-MM-DD */
  date: string;
  startTime: string;
  endTime: string;
  createdAt: string | null;
};

export type TimeBlockItem = {
  _id: string;
  title: string;
  type: "unavailable" | "travel";
  start: string;
  end: string;
  location?: Address;
  recurrence?: {
    frequency: "daily" | "weekly";
    weekdays?: number[];
    until?: string;
  };
};

/** Booking id from `/dashboard/bookings/[id]`, or null for other paths. */
export function getBookingDetailsId(pathname: string): string | null {
  const match = pathname.match(/^\/dashboard\/bookings\/([^/]+)\/?$/);
  if (!match || match[1] === "new") return null;
  return decodeURIComponent(match[1]);
}

export type BookingFormTarget = { mode: "new" } | { mode: "edit"; id: string };

/** `/dashboard/bookings/new` or `/dashboard/bookings/[id]/edit`, else null. */
export function getBookingFormTarget(pathname: string): BookingFormTarget | null {
  if (/^\/dashboard\/bookings\/new\/?$/.test(pathname)) return { mode: "new" };
  const match = pathname.match(/^\/dashboard\/bookings\/([^/]+)\/edit\/?$/);
  if (!match || match[1] === "new") return null;
  return { mode: "edit", id: decodeURIComponent(match[1]) };
}

export type CatalogEditorTarget = {
  type: "event" | "style";
  /** Null = new. */
  id: string | null;
};

export const EVENTS_SETTINGS_HREF = "/dashboard/settings/events";

export function buildCatalogEditorHref(
  type: CatalogEditorTarget["type"],
  id: string | null,
  /** Prefill a new editor from this item. Ignored when `id` is set. */
  duplicateId?: string | null
) {
  const path = `${EVENTS_SETTINGS_HREF}/${type}/${id ? encodeURIComponent(id) : "new"}`;
  if (!id && duplicateId) {
    return `${path}?duplicate=${encodeURIComponent(duplicateId)}`;
  }
  return path;
}

/** `/dashboard/settings/events/(event|style)/(new|[id])`, else null. */
export function getCatalogEditorTarget(
  pathname: string
): CatalogEditorTarget | null {
  const match = pathname.match(
    /^\/dashboard\/settings\/events\/(event|style)\/([^/]+)\/?$/
  );
  if (!match) return null;
  const id = decodeURIComponent(match[2]);
  return {
    type: match[1] as CatalogEditorTarget["type"],
    id: id === "new" ? null : id,
  };
}

/** Category from `/dashboard/settings/[category]` (or an events editor page), or null for other paths. */
export function getSettingsCategory(pathname: string): SettingsCategory | null {
  if (getCatalogEditorTarget(pathname)) return "events";
  const match = pathname.match(/^\/dashboard\/settings\/([^/]+)\/?$/);
  if (!match) return null;
  const slug = decodeURIComponent(match[1]);
  return (SETTINGS_CATEGORIES as readonly string[]).includes(slug)
    ? (slug as SettingsCategory)
    : null;
}

export function getDashboardSection(pathname: string): DashboardSection {
  if (getSettingsCategory(pathname)) return "settings-category";
  if (getBookingFormTarget(pathname)) return "booking-form";
  if (getBookingDetailsId(pathname)) return "booking-details";
  if (pathname.startsWith("/dashboard/payments")) return "payments";
  if (pathname.startsWith("/dashboard/notifications")) return "notifications";
  if (pathname.startsWith("/dashboard/blocked/dates/new")) return "block-dates";
  if (pathname.startsWith("/dashboard/blocked/slots/new")) return "block-slots";
  if (pathname.startsWith("/dashboard/blocked")) return "blocked";
  if (pathname.startsWith("/dashboard/hot-dates/new")) return "hot-dates-new";
  if (pathname.startsWith("/dashboard/hot-dates")) return "hot-dates";
  if (pathname.startsWith("/dashboard/booking-period")) return "booking-period";
  if (pathname.startsWith("/dashboard/bookings")) return "bookings";
  if (pathname.startsWith("/dashboard/settings")) return "settings";
  if (pathname.startsWith("/dashboard/profile/reviews")) return "profile-reviews";
  if (pathname.startsWith("/dashboard/profile")) return "profile";
  return "home";
}
