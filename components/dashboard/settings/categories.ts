import {
  IconBell,
  IconCalendar,
  IconNavigation,
  IconCalendarQuestion,
  IconCar,
  IconClock,
  IconCreditCard,
  IconFileInvoice,
  IconLock,
  IconMessage,
  IconPalette,
  IconSparkles,
  IconTag,
  IconTrash,
  IconUserCircle,
  type Icon,
} from "@tabler/icons-react";

import type { UserRole } from "@/schemas/roleSchema";
import type { SettingsCategory } from "@/utils/dashboardShell";
import {
  accountUsesLooks,
  accountUsesStyles,
  catalogSettingsLabel,
  type StyleTerms,
} from "@/utils/styleTerms";

export const SETTINGS_GROUPS: { title: string; categories: SettingsCategory[] }[] = [
  {
    title: "Business",
    categories: [
      "pricing-model",
      "travel-fee",
      "time-slots",
      "events",
      "client-info",
      "booking-requests",
      "messages",
    ],
  },
  { title: "Payments", categories: ["payment-method", "invoice"] },
  {
    title: "App",
    categories: ["google-calendar", "navigation", "theme", "notifications"],
  },
  { title: "Account", categories: ["password", "delete-account"] },
];

export const SETTINGS_CATEGORY_META: Record<
  SettingsCategory,
  { label: string; description: string; icon: Icon }
> = {
  "pricing-model": {
    label: "Pricing model & role",
    description: "Your role, and whether you charge clients by event or by style.",
    icon: IconTag,
  },
  events: {
    label: "Events & styles",
    description: "Manage what clients can book from your profile.",
    icon: IconSparkles,
  },
  "time-slots": {
    label: "Time slots & morning call",
    description: "The times clients can book, and the morning call charge.",
    icon: IconClock,
  },
  "travel-fee": {
    label: "Travel fee",
    description: "Charge by distance, by state, or a mix of both.",
    icon: IconCar,
  },
  "client-info": {
    label: "Client information",
    description: "What clients fill in on the final details step of booking.",
    icon: IconUserCircle,
  },
  "booking-requests": {
    label: "Booking requests",
    description: "Approve each booking before the client pays.",
    icon: IconCalendarQuestion,
  },
  "payment-method": {
    label: "Payment method",
    description: "How clients pay you, and when full payment is due.",
    icon: IconCreditCard,
  },
  invoice: {
    label: "Invoice",
    description: "Company details and terms shown on your invoices.",
    icon: IconFileInvoice,
  },
  messages: {
    label: "Message templates",
    description: "WhatsApp messages you send to clients.",
    icon: IconMessage,
  },
  navigation: {
    label: "Navigation preference",
    description: "Choose whether Navigate opens Google Maps or Waze.",
    icon: IconNavigation,
  },
  "google-calendar": {
    label: "Calendar Sync",
    description:
      "Sync confirmed bookings to your calendar and import events as bookings.",
    icon: IconCalendar,
  },
  theme: {
    label: "Theme",
    description: "Pick a color and light or dark mode for your dashboard and booking page.",
    icon: IconPalette,
  },
  notifications: {
    label: "App & notifications",
    description: "Install the app and get alerts for new and upcoming bookings.",
    icon: IconBell,
  },
  password: {
    label: "Reset password",
    description: "Get a code by email and set a new password.",
    icon: IconLock,
  },
  "delete-account": {
    label: "Delete account",
    description:
      "Remove your login and profile. Invoices and booking records stay for 7 years.",
    icon: IconTrash,
  },
};

/** `SETTINGS_CATEGORY_META` with "style" wording swapped for the user's role (makeup artists say "look"). */
export function getSettingsCategoryMeta(
  category: SettingsCategory,
  styleTerms: StyleTerms,
  roles: readonly UserRole[] = []
) {
  const meta = SETTINGS_CATEGORY_META[category];
  if (category === "pricing-model") {
    const pricedAs =
      accountUsesLooks(roles) && accountUsesStyles(roles)
        ? "style or look"
        : styleTerms.one;
    return {
      ...meta,
      description: `Your roles, and whether you charge clients by event or by ${pricedAs}.`,
    };
  }
  if (category === "events") {
    return {
      ...meta,
      label: roles.length ? catalogSettingsLabel(roles) : `Events & ${styleTerms.many}`,
    };
  }
  return meta;
}
