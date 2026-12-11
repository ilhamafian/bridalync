"use client";
import { SettingsCard, SettingsList, GlassRadioGroup } from "@/components/dashboard/GlassCard";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  IconBrandStripe,
  IconBrush,
  IconBuildingBank,
  IconClock,
  IconCreditCard,
  IconEye,
  IconEyeOff,
  IconMan,
  IconPackage,
  IconPlus,
  IconScissors,
  IconSparkles,
  IconSunrise,
  IconTrash,
  IconUserHeart,
  IconWoman,
  type Icon,
} from "@tabler/icons-react";

import { ProcessingFeeHint } from "@/components/catalog/ProcessingFeeHint";
import { CompanyLogoUpload } from "@/components/CompanyLogoUpload";
import { IconBadge, RowText, SettingsFeedback, SettingsSection, settingsListClassName, settingsRowClassName } from "@/components/dashboard/settings/SettingsUi";
import {
  TravelSettingsFields,
  useTravelSettingsForm,
} from "@/components/dashboard/settings/TravelSettingsFields";
import { useStyleTerms } from "@/components/dashboard/StyleTermsProvider";
import { PaymentQrUpload } from "@/components/PaymentQrUpload";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { Address } from "@/schemas/addressSchema";
import type { ClientInfoSetting } from "@/schemas/clientInfoSchema";
import {
  formatRoleList,
  getUserRoles,
  USER_ROLE_LABELS,
  type UserRole,
} from "@/schemas/roleSchema";
import { usesLooks } from "@/utils/styleTerms";
import {
  getDefaultTimeSlots,
  hasManualTransferDetails,
  DEFAULT_SCHEDULE_INTERVAL,
  type AccommodationProvider,
  type MorningCallSetting,
  type NavigationApp,
  type PaymentMethod,
  type RegionId,
  type RegionPrices,
  type ScheduleSetting,
  type TimeSlot,
  type TravelMode,
  type TravelRegionMode,
} from "@/schemas/settingSchema";
import {
  buildPaymentLinkMessage,
  buildReviewRequestMessage,
  DEFAULT_PAYMENT_LINK_TEMPLATE,
  PAYMENT_LINK_PLACEHOLDERS,
  PAYMENT_LINK_PLACEHOLDER,
  DEFAULT_REVIEW_REQUEST_TEMPLATE,
  REVIEW_REQUEST_PLACEHOLDERS,
  REVIEW_REQUEST_TEMPLATE_MAX_LENGTH,
} from "@/utils/booking/messages";
import { DEFAULT_MORNING_CALL_BEFORE } from "@/utils/booking/morningCall";
import { deriveSchedule } from "@/utils/booking/schedule";
import type { SchedulingMode } from "@/schemas/userSchema";
import type { SettingsCategory } from "@/utils/dashboardShell";

export type SettingsItem = {
  _id: string;
  charge_by: "package" | "style";
  travel: {
    enabled: boolean;
    mode?: TravelMode;
    rate_per_km: number;
    distance_rates?: { over_km: number; rate_per_km: number }[];
    long_distance_rate_per_km?: number;
    long_distance_threshold_km?: number;
    location: Address;
    region_mode?: TravelRegionMode;
    region_prices?: RegionPrices;
    accommodation_by?: AccommodationProvider;
    base_region?: RegionId;
    travel_buffer_regions?: RegionId[];
    unserved_regions?: RegionId[];
  };
  payment: {
    balance_due_before: number;
    method: PaymentMethod;
    qr_image_url?: string;
    payee_name?: string;
    bank_name?: string;
    account_number?: string;
  };
  invoice: {
    company_name: string;
    company_registration_number?: string;
    company_logo?: string;
    terms_and_conditions: string;
  };
  time_slots: TimeSlot[];
  schedule?: ScheduleSetting | null;
  morning_call?: MorningCallSetting | null;
  messages: { review_request?: string; payment_link?: string };
  client_info: ClientInfoSetting;
  booking_requests: boolean;
  show_whatsapp_button?: boolean;
  navigation_app: NavigationApp;
  max_booking_year?: number;
};

const inputClassName = cn(
  "h-10 w-full rounded-md border border-border bg-white/60 px-3 text-sm text-foreground dark:bg-white/5",
  "placeholder:text-muted-foreground",
  "outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
);

const textareaClassName = cn(
  "min-h-40 w-full rounded-md border border-border bg-white/60 px-3 py-2 text-sm text-foreground dark:bg-white/5",
  "placeholder:text-muted-foreground",
  "outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
);

/** `<input type="time">` may include seconds; slots are stored as HH:mm. */
function toHmTime(value: string) {
  const match = /^(\d{2}:\d{2})/.exec(value);
  return match?.[1] ?? "";
}

type TimeSlotDraft = TimeSlot & { id: string };

function timeSlotDraft(slot: TimeSlot, id: string): TimeSlotDraft {
  return { id, startTime: slot.startTime, endTime: slot.endTime };
}

/**
 * Uncontrolled on purpose. Writing `value` back on each change (or keying the
 * row by the time) resets the native picker after the first tap, so the field
 * never shows the time the user finished on.
 */
function TimeField({
  className,
  defaultValue,
  ariaLabel,
  onValueChange,
}: {
  className?: string;
  defaultValue: string;
  ariaLabel: string;
  onValueChange: (value: string) => void;
}) {
  return (
    <Input
      className={className}
      type="time"
      defaultValue={defaultValue}
      aria-label={ariaLabel}
      onChange={(event) => {
        const next = toHmTime(event.currentTarget.value);
        if (next) onValueChange(next);
      }}
      onBlur={(event) => {
        const next = toHmTime(event.currentTarget.value);
        if (next) onValueChange(next);
      }}
    />
  );
}

const ROLE_OPTIONS: { value: UserRole; icon: Icon }[] = [
  { value: "makeupartist", icon: IconBrush },
  { value: "groomstylist", icon: IconMan },
  { value: "hijabstylist", icon: IconWoman },
  { value: "hairstylist", icon: IconScissors },
  { value: "brideassistant", icon: IconUserHeart },
];

type SectionKey =
  | "charge_by"
  | "travel"
  | "payment"
  | "invoice"
  | "time_slots"
  | "messages"
  | "payouts";

type StripeSetupPhase = "verifying" | "incomplete" | null;

const STRIPE_PAYOUT_MESSAGES: Record<
  string,
  { section: SectionKey; kind: "success" | "error"; message: string }
> = {
  ready: {
    section: "payment",
    kind: "success",
    message: "Stripe is connected. You can enable Payment Gateway.",
  },
  pending: {
    section: "payouts",
    kind: "success",
    message:
      "Stripe is reviewing your account. Payment Gateway unlocks when verification finishes.",
  },
  incomplete: {
    section: "payouts",
    kind: "error",
    message: "Stripe setup is incomplete. Continue setup to finish required details.",
  },
  missing: {
    section: "payouts",
    kind: "error",
    message: "No Stripe account found. Set up Stripe to continue.",
  },
  error: {
    section: "payouts",
    kind: "error",
    message: "Something went wrong with Stripe. Try opening setup again.",
  },
};

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

function SettingsPanel({
  error,
  success,
  saving,
  disabled = false,
  onSave,
  children,
}: {
  error?: string;
  success?: string;
  saving: boolean;
  disabled?: boolean;
  onSave: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4">
      {children}
      <SettingsFeedback error={error} success={success} />
      <Button
        type="button"
        size="lg"
        className="min-h-11"
        onClick={onSave}
        disabled={saving || disabled}
      >
        {saving ? <Spinner /> : null}
        {saving ? "Saving..." : "Save"}
      </Button>
    </div>
  );
}

function stripeStatusLabel(
  stripeConnected: boolean,
  hasStripeAccount: boolean,
  setupPhase: StripeSetupPhase
) {
  if (stripeConnected) return "Connected";
  if (setupPhase === "verifying") return "Verifying";
  if (hasStripeAccount || setupPhase === "incomplete") return "Setup incomplete";
  return "Not connected";
}

export function SettingsManager({
  category,
  initialSettings,
  isStripeConnected,
  hasStripeAccount,
  freelancerName,
  initialRole,
  initialRoles,
  onChargeByChange,
  onTravelChange,
  onPaymentMethodChange,
  scheduling = "slot",
}: {
  category: SettingsCategory | null;
  initialSettings: SettingsItem;
  isStripeConnected: boolean;
  hasStripeAccount: boolean;
  freelancerName: string;
  initialRole: UserRole | null;
  initialRoles?: readonly UserRole[] | null;
  onChargeByChange?: (chargeBy: SettingsItem["charge_by"]) => void;
  onTravelChange?: (travel: SettingsItem["travel"]) => void;
  onPaymentMethodChange?: (method: PaymentMethod) => void;
  /** Ready-by scheduling edits working hours. Slot accounts edit listed times. */
  scheduling?: SchedulingMode;
}) {
  const styleTerms = useStyleTerms();
  const [settings, setSettings] = useState(initialSettings);
  const [chargeBy, setChargeBy] = useState(initialSettings.charge_by);
  const startingRoles = getUserRoles({ roles: initialRoles, role: initialRole });
  const [savedRoles, setSavedRoles] = useState<UserRole[]>(startingRoles);
  const [selectedRoles, setSelectedRoles] = useState<UserRole[]>(startingRoles);
  const [removeRolesOpen, setRemoveRolesOpen] = useState(false);
  const travelForm = useTravelSettingsForm(initialSettings.travel);
  const [balanceDueBefore, setBalanceDueBefore] = useState(
    String(initialSettings.payment.balance_due_before)
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    initialSettings.payment.method ?? "manual_transfer"
  );
  const [qrImageUrl, setQrImageUrl] = useState(
    initialSettings.payment.qr_image_url ?? ""
  );
  const [payeeName, setPayeeName] = useState(
    initialSettings.payment.payee_name ?? ""
  );
  const [bankName, setBankName] = useState(
    initialSettings.payment.bank_name ?? ""
  );
  const [accountNumber, setAccountNumber] = useState(
    initialSettings.payment.account_number ?? ""
  );
  const [uploadingQr, setUploadingQr] = useState(false);
  const [companyName, setCompanyName] = useState(
    initialSettings.invoice.company_name
  );
  const [companyReg, setCompanyReg] = useState(
    initialSettings.invoice.company_registration_number ?? ""
  );
  const [companyLogo, setCompanyLogo] = useState(
    initialSettings.invoice.company_logo ?? ""
  );
  const [terms, setTerms] = useState(
    initialSettings.invoice.terms_and_conditions
  );
  const openingSchedule =
    initialSettings.schedule ?? deriveSchedule(initialSettings.time_slots);
  const [workStart, setWorkStart] = useState(openingSchedule.start);
  const [workEnd, setWorkEnd] = useState(openingSchedule.end);
  const workStartRef = useRef(openingSchedule.start);
  const workEndRef = useRef(openingSchedule.end);
  const [hoursVersion, setHoursVersion] = useState(0);
  const [timeSlots, setTimeSlots] = useState<TimeSlotDraft[]>(() =>
    initialSettings.time_slots.map((slot, index) =>
      timeSlotDraft(slot, `slot-${index}`)
    )
  );
  const [timeSlotsVersion, setTimeSlotsVersion] = useState(0);
  const addedSlotCount = useRef(0);
  const timeSlotsRef = useRef(timeSlots);
  const [travelBufferMinutes, setTravelBufferMinutes] = useState(
    String(openingSchedule.travel_buffer_minutes)
  );
  const [sessionDurationHours, setSessionDurationHours] = useState(() => {
    const minutes = initialSettings.schedule?.session_duration_minutes ?? 120;
    return Number((minutes / 60).toFixed(2)).toString();
  });
  const showWorkingHoursDuration =
    savedRoles.length === 0 || savedRoles.some((role) => role !== "brideassistant");
  const [morningCallEnabled, setMorningCallEnabled] = useState(
    initialSettings.morning_call?.enabled ?? false
  );
  const [morningCallBefore, setMorningCallBefore] = useState(
    initialSettings.morning_call?.before ?? DEFAULT_MORNING_CALL_BEFORE
  );
  const morningCallBeforeRef = useRef(morningCallBefore);
  const [morningCallPrice, setMorningCallPrice] = useState(
    String(initialSettings.morning_call?.price ?? "")
  );
  const [morningCallShowPrice, setMorningCallShowPrice] = useState(
    initialSettings.morning_call?.show_price !== false
  );
  const morningCallSlots = timeSlots.filter(
    (slot) => slot.startTime < morningCallBefore
  );
  const [reviewTemplate, setReviewTemplate] = useState(
    initialSettings.messages?.review_request?.trim() ||
      DEFAULT_REVIEW_REQUEST_TEMPLATE
  );
  const [paymentLinkTemplate, setPaymentLinkTemplate] = useState(
    initialSettings.messages?.payment_link?.trim() ||
      DEFAULT_PAYMENT_LINK_TEMPLATE
  );
  const reviewTemplateRef = useRef<HTMLTextAreaElement>(null);
  const paymentLinkTemplateRef = useRef<HTMLTextAreaElement>(null);

  const [savingSection, setSavingSection] = useState<SectionKey | null>(null);
  const [sectionError, setSectionError] = useState<Partial<Record<SectionKey, string>>>({});
  const [sectionSuccess, setSectionSuccess] = useState<Partial<Record<SectionKey, string>>>({});
  const [stripeConnected, setStripeConnected] = useState(isStripeConnected);
  const [stripeSetupPhase, setStripeSetupPhase] = useState<StripeSetupPhase>(
    hasStripeAccount && !isStripeConnected ? "incomplete" : null
  );
  const [connectingStripe, setConnectingStripe] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const status = searchParams.get("stripe_payout");
    if (!status) return;

    const feedback = STRIPE_PAYOUT_MESSAGES[status];
    if (feedback) {
      if (feedback.kind === "success") {
        setSectionSuccess((current) => ({
          ...current,
          [feedback.section]: feedback.message,
        }));
        setSectionError((current) => ({
          ...current,
          [feedback.section]: undefined,
        }));
      } else {
        setSectionError((current) => ({
          ...current,
          [feedback.section]: feedback.message,
        }));
        setSectionSuccess((current) => ({
          ...current,
          [feedback.section]: undefined,
        }));
      }
    }

    if (status === "ready") {
      setStripeConnected(true);
      setStripeSetupPhase(null);
    } else if (status === "pending") {
      setStripeConnected(false);
      setStripeSetupPhase("verifying");
    } else if (status === "incomplete" || status === "missing") {
      setStripeConnected(false);
      setStripeSetupPhase(status === "missing" ? null : "incomplete");
    }

    router.replace("/dashboard/settings/payment-method", { scroll: false });
  }, [router, searchParams]);

  function commitTimeSlots(next: TimeSlotDraft[]) {
    timeSlotsRef.current = next;
    setTimeSlots(next);
  }

  function updateTimeSlot(index: number, patch: Partial<TimeSlot>) {
    commitTimeSlots(
      timeSlotsRef.current.map((slot, i) =>
        i === index ? { ...slot, ...patch } : slot
      )
    );
  }

  function commitWorkStart(value: string) {
    workStartRef.current = value;
    setWorkStart(value);
  }

  function commitWorkEnd(value: string) {
    workEndRef.current = value;
    setWorkEnd(value);
  }

  function commitMorningCallBefore(value: string) {
    morningCallBeforeRef.current = value;
    setMorningCallBefore(value);
  }

  function clearSectionFeedback(section: SectionKey) {
    setSectionError((current) => ({ ...current, [section]: undefined }));
    setSectionSuccess((current) => ({ ...current, [section]: undefined }));
  }

  function applySavedSetting(next: SettingsItem) {
    setSettings(next);
    setChargeBy(next.charge_by);
    travelForm.reset(next.travel);
    setBalanceDueBefore(String(next.payment.balance_due_before));
    setPaymentMethod(next.payment.method ?? "manual_transfer");
    setQrImageUrl(next.payment.qr_image_url ?? "");
    setPayeeName(next.payment.payee_name ?? "");
    setBankName(next.payment.bank_name ?? "");
    setAccountNumber(next.payment.account_number ?? "");
    setCompanyName(next.invoice.company_name);
    setCompanyReg(next.invoice.company_registration_number ?? "");
    setCompanyLogo(next.invoice.company_logo ?? "");
    setTerms(next.invoice.terms_and_conditions);
    const nextSchedule = next.schedule ?? deriveSchedule(next.time_slots);
    commitWorkStart(nextSchedule.start);
    commitWorkEnd(nextSchedule.end);
    setTravelBufferMinutes(String(nextSchedule.travel_buffer_minutes));
    setHoursVersion((version) => version + 1);
    const nextSlots = next.time_slots.map((slot, index) =>
      timeSlotDraft(slot, `slot-${index}`)
    );
    commitTimeSlots(nextSlots);
    setTimeSlotsVersion((version) => version + 1);
    setMorningCallEnabled(next.morning_call?.enabled ?? false);
    commitMorningCallBefore(
      next.morning_call?.before ?? DEFAULT_MORNING_CALL_BEFORE
    );
    setMorningCallPrice(String(next.morning_call?.price ?? ""));
    setMorningCallShowPrice(next.morning_call?.show_price !== false);
    setReviewTemplate(
      next.messages?.review_request?.trim() || DEFAULT_REVIEW_REQUEST_TEMPLATE
    );
    setPaymentLinkTemplate(
      next.messages?.payment_link?.trim() || DEFAULT_PAYMENT_LINK_TEMPLATE
    );
  }

  async function patchSettings(
    section: SectionKey,
    payload: Record<string, unknown>
  ) {
    clearSectionFeedback(section);
    setSavingSection(section);

    try {
      const response = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setSectionError((current) => ({
          ...current,
          [section]:
            typeof data.error === "string"
              ? data.error
              : "Failed to save settings.",
        }));
        return null;
      }

      const saved = data.setting as SettingsItem;
      applySavedSetting(saved);
      setSectionSuccess((current) => ({
        ...current,
        [section]: "Saved.",
      }));
      return saved;
    } finally {
      setSavingSection(null);
    }
  }

  function toggleRole(next: UserRole) {
    setSelectedRoles((current) => {
      if (current.includes(next)) return current.filter((role) => role !== next);
      if (current.length >= 2) return current;
      return [...current, next];
    });
  }

  function rolesChanged() {
    return (
      savedRoles.length !== selectedRoles.length ||
      savedRoles.some((role, index) => role !== selectedRoles[index])
    );
  }

  function removedRoleLabels() {
    return formatRoleList(savedRoles.filter((role) => !selectedRoles.includes(role)));
  }

  async function saveRoles(nextRoles: UserRole[]) {
    const response = await fetch("/api/role", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roles: nextRoles }),
    });
    if (!response.ok) {
      setSectionError((current) => ({
        ...current,
        charge_by: "Failed to save your roles.",
      }));
      return false;
    }
    setSavedRoles(nextRoles);
    return true;
  }

  async function saveChargeBy() {
    if (
      chargeBy === "style" &&
      settings.travel.enabled &&
      (settings.travel.mode === "region" || settings.travel.mode === "hybrid")
    ) {
      setSectionError((current) => ({
        ...current,
        charge_by:
          "Travel is priced by state or hybrid, so clients are charged by event. Switch the travel fee to distance before charging by style.",
      }));
      return;
    }

    if (selectedRoles.length === 0) {
      setSectionError((current) => ({
        ...current,
        charge_by: "Choose at least one role.",
      }));
      return;
    }

    const roleChanged = rolesChanged();
    if (roleChanged && removedRoleLabels() && !removeRolesOpen) {
      setRemoveRolesOpen(true);
      return;
    }
    setRemoveRolesOpen(false);
    if (roleChanged) {
      clearSectionFeedback("charge_by");
      setSavingSection("charge_by");
      const ok = await saveRoles(selectedRoles).finally(() => setSavingSection(null));
      if (!ok) return;
    }

    const payload: Record<string, unknown> = { charge_by: chargeBy };
    if (chargeBy !== settings.charge_by) {
      payload.time_slots = getDefaultTimeSlots(chargeBy);
    }
    const saved = await patchSettings("charge_by", payload);
    if (saved) onChargeByChange?.(saved.charge_by);
    if (roleChanged) router.refresh();
  }

  async function saveTravel() {
    const result = travelForm.buildTravel();
    if ("error" in result) {
      setSectionError((current) => ({ ...current, travel: result.error }));
      return;
    }
    const switchesToEvent =
      result.travel.enabled &&
      (result.travel.mode === "region" || result.travel.mode === "hybrid") &&
      settings.charge_by !== "package";
    const saved = await patchSettings("travel", {
      travel: result.travel,
      ...(switchesToEvent ? { charge_by: "package" } : {}),
    });
    if (saved) {
      onTravelChange?.(saved.travel);
      if (saved.charge_by !== settings.charge_by) {
        onChargeByChange?.(saved.charge_by);
      }
      router.refresh();
    }
  }

  async function savePayment() {
    const days = Number.parseInt(balanceDueBefore, 10);
    if (!Number.isFinite(days) || days < 0) {
      setSectionError((current) => ({
        ...current,
        payment: "Enter a valid number of days.",
      }));
      return;
    }

    if (paymentMethod === "payment_gateway" && !stripeConnected) {
      setSectionError((current) => ({
        ...current,
        payment: hasStripeAccount
          ? "Wait for Stripe verification to finish before enabling Payment Gateway."
          : "Set up Stripe before enabling Payment Gateway.",
      }));
      return;
    }

    const transferDetails = {
      qr_image_url: qrImageUrl.trim() || undefined,
      payee_name: payeeName.trim() || undefined,
      bank_name: bankName.trim() || undefined,
      account_number: accountNumber.trim() || undefined,
    };

    if (
      paymentMethod === "manual_transfer" &&
      !hasManualTransferDetails({
        qr_image_url: transferDetails.qr_image_url,
        payee_name: transferDetails.payee_name,
        bank_name: transferDetails.bank_name,
        account_number: transferDetails.account_number,
      })
    ) {
      setSectionError((current) => ({
        ...current,
        payment:
          "Upload your payment QR and fill in payee name, bank, and account number.",
      }));
      return;
    }

    const saved = await patchSettings("payment", {
      payment: {
        balance_due_before: days,
        method: paymentMethod,
        ...transferDetails,
      },
    });
    if (saved) {
      onPaymentMethodChange?.(saved.payment.method ?? "manual_transfer");
    }
  }

  async function saveInvoice() {
    if (!companyName.trim()) {
      setSectionError((current) => ({
        ...current,
        invoice: "Company name is required.",
      }));
      return;
    }
    if (!terms.trim()) {
      setSectionError((current) => ({
        ...current,
        invoice: "Terms and conditions are required.",
      }));
      return;
    }

    await patchSettings("invoice", {
      invoice: {
        company_name: companyName.trim(),
        company_registration_number: companyReg.trim() || undefined,
        company_logo: companyLogo,
        terms_and_conditions: terms.trim(),
      },
    });
  }

  async function saveCompanyLogo(url: string) {
    setCompanyLogo(url);
    clearSectionFeedback("invoice");
    setSavingSection("invoice");

    try {
      const response = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoice: { company_logo: url },
        }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setSectionError((current) => ({
          ...current,
          invoice:
            typeof data.error === "string"
              ? data.error
              : "Failed to save logo.",
        }));
        return;
      }

      const saved = data.setting as SettingsItem;
      setSettings(saved);
      setCompanyLogo(saved.invoice.company_logo ?? "");
      setSectionSuccess((current) => ({
        ...current,
        invoice: url ? "Logo saved." : "Logo removed.",
      }));
    } finally {
      setSavingSection(null);
    }
  }

  async function saveTimeSlots() {
    const morningCallBeforeValue = morningCallBeforeRef.current;
    if (scheduling !== "dynamic") {
      const slots = timeSlotsRef.current;
      if (slots.length === 0) {
        setSectionError((current) => ({
          ...current,
          time_slots: "Add at least one time slot.",
        }));
        return;
      }
      for (const slot of slots) {
        if (!slot.startTime || !slot.endTime) {
          setSectionError((current) => ({
            ...current,
            time_slots: "Each slot needs a start and end time.",
          }));
          return;
        }
        if (slot.startTime >= slot.endTime) {
          setSectionError((current) => ({
            ...current,
            time_slots: "End time must be after start time.",
          }));
          return;
        }
      }
      const price = morningCallPrice.trim() === "" ? 0 : Number(morningCallPrice);
      if (morningCallEnabled) {
        if (!morningCallBeforeValue) {
          setSectionError((current) => ({
            ...current,
            time_slots: "Pick the morning call time.",
          }));
          return;
        }
        if (!Number.isFinite(price) || price <= 0) {
          setSectionError((current) => ({
            ...current,
            time_slots: "Enter a morning call charge above RM 0.",
          }));
          return;
        }
      }
      const saved = await patchSettings("time_slots", {
        time_slots: slots.map(({ startTime, endTime }) => ({
          startTime,
          endTime,
        })),
        morning_call: {
          enabled: morningCallEnabled,
          before: morningCallBeforeValue || DEFAULT_MORNING_CALL_BEFORE,
          price: Number.isFinite(price) && price > 0 ? price : 0,
          show_price: morningCallShowPrice,
        },
      });
      if (saved) router.refresh();
      return;
    }

    const start = workStartRef.current;
    const end = workEndRef.current;
    if (!start || !end || start >= end) {
      setSectionError((current) => ({
        ...current,
        time_slots: "End time must be after the start of working hours.",
      }));
      return;
    }
    const buffer = Number(travelBufferMinutes);
    if (!Number.isInteger(buffer) || buffer < 0) {
      setSectionError((current) => ({
        ...current,
        time_slots: "Enter a travel gap in whole minutes.",
      }));
      return;
    }

    let sessionDurationMinutes: number | undefined =
      settings.schedule?.session_duration_minutes;
    if (showWorkingHoursDuration) {
      const hours = Number(sessionDurationHours);
      const minutes = Math.round(hours * 60);
      if (!Number.isFinite(hours) || minutes < 15 || minutes > 12 * 60) {
        setSectionError((current) => ({
          ...current,
          time_slots: "Enter a session duration between 0.25 and 12 hours.",
        }));
        return;
      }
      sessionDurationMinutes = minutes;
    }

    const price = morningCallPrice.trim() === "" ? 0 : Number(morningCallPrice);
    if (morningCallEnabled) {
      if (!morningCallBeforeValue) {
        setSectionError((current) => ({
          ...current,
          time_slots: "Pick the morning call time.",
        }));
        return;
      }
      if (!Number.isFinite(price) || price <= 0) {
        setSectionError((current) => ({
          ...current,
          time_slots: "Enter a morning call charge above RM 0.",
        }));
        return;
      }
    }

    const saved = await patchSettings("time_slots", {
      schedule: {
        start,
        end,
        interval_minutes: DEFAULT_SCHEDULE_INTERVAL,
        travel_buffer_minutes: buffer,
        ...(sessionDurationMinutes != null
          ? { session_duration_minutes: sessionDurationMinutes }
          : {}),
      },
      morning_call: {
        enabled: morningCallEnabled,
        before: morningCallBeforeValue || DEFAULT_MORNING_CALL_BEFORE,
        price: Number.isFinite(price) && price > 0 ? price : 0,
        show_price: morningCallShowPrice,
      },
    });
    if (saved) router.refresh();
  }

  async function saveMessages() {
    const review = reviewTemplate.trim();
    const paymentLink = paymentLinkTemplate.trim();
    if (
      review.length > REVIEW_REQUEST_TEMPLATE_MAX_LENGTH ||
      paymentLink.length > REVIEW_REQUEST_TEMPLATE_MAX_LENGTH
    ) {
      setSectionError((current) => ({
        ...current,
        messages: `Keep each message under ${REVIEW_REQUEST_TEMPLATE_MAX_LENGTH} characters.`,
      }));
      return;
    }

    const saved = await patchSettings("messages", {
      messages: {
        review_request:
          review === DEFAULT_REVIEW_REQUEST_TEMPLATE ? "" : review,
        payment_link:
          paymentLink === DEFAULT_PAYMENT_LINK_TEMPLATE ? "" : paymentLink,
      },
    });
    if (saved) router.refresh();
  }

  function insertIntoTemplate(
    token: string,
    textareaRef: React.RefObject<HTMLTextAreaElement | null>,
    value: string,
    setValue: React.Dispatch<React.SetStateAction<string>>
  ) {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? value.length;
    const end = textarea?.selectionEnd ?? value.length;
    setValue((current) => current.slice(0, start) + token + current.slice(end));
    requestAnimationFrame(() => {
      if (!textarea) return;
      textarea.focus();
      const caret = start + token.length;
      textarea.setSelectionRange(caret, caret);
    });
  }

  function insertReviewPlaceholder(token: string) {
    insertIntoTemplate(token, reviewTemplateRef, reviewTemplate, setReviewTemplate);
  }

  function insertPaymentLinkPlaceholder(token: string) {
    insertIntoTemplate(
      token,
      paymentLinkTemplateRef,
      paymentLinkTemplate,
      setPaymentLinkTemplate
    );
  }

  async function handleStripeConnect() {
    clearSectionFeedback("payouts");
    setConnectingStripe(true);

    try {
      const response = await fetch("/api/stripe/connect/account-link", {
        method: "POST",
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.ready === true) {
        setStripeConnected(true);
        setStripeSetupPhase(null);
        setSectionSuccess((current) => ({
          ...current,
          payouts: STRIPE_PAYOUT_MESSAGES.ready.message,
          payment: STRIPE_PAYOUT_MESSAGES.ready.message,
        }));
        setSectionError((current) => ({
          ...current,
          payouts: undefined,
          payment: undefined,
        }));
        router.refresh();
        return;
      }
      if (!response.ok || typeof data.url !== "string") {
        setSectionError((current) => ({
          ...current,
          payouts:
            typeof data.error === "string"
              ? data.error
              : "Could not start Stripe onboarding.",
        }));
        return;
      }

      window.location.href = data.url;
    } finally {
      setConnectingStripe(false);
    }
  }

  if (category === "pricing-model") {
    return (
      <SettingsPanel
        error={sectionError.charge_by}
        success={sectionSuccess.charge_by}
        saving={savingSection === "charge_by"}
        onSave={saveChargeBy}
      >
        <SettingsSection title="Charge clients by">
          <GlassRadioGroup
            value={chargeBy}
            onValueChange={(value) => setChargeBy(value as "package" | "style")}
          >
            <label className={cn(settingsRowClassName, "cursor-pointer")}>
              <IconBadge icon={IconPackage} />
              <RowText
                title="By event"
                description="One price for the event."
              />
              <RadioGroupItem value="package" aria-label="By event" />
            </label>
            <label className={cn(settingsRowClassName, "cursor-pointer")}>
              <IconBadge icon={IconSparkles} />
              <RowText
                title={`By ${styleTerms.one}`}
                description={`A price for each ${styleTerms.one}.`}
              />
              <RadioGroupItem value="style" aria-label={`By ${styleTerms.one}`} />
            </label>
          </GlassRadioGroup>
          <p className="text-xs text-muted-foreground">
            Changing this resets your default time slots.
          </p>
          {settings.travel.enabled &&
          (settings.travel.mode === "region" ||
            settings.travel.mode === "hybrid") ? (
            <p className="text-xs text-muted-foreground">
              Travel is priced by state or hybrid, so clients are charged by
              event. Switch the travel fee to distance to charge by{" "}
              {styleTerms.one}.
            </p>
          ) : null}
        </SettingsSection>
        <SettingsSection title="Your roles">
          <div className={settingsListClassName}>
            {ROLE_OPTIONS.map((option) => {
              const checked = selectedRoles.includes(option.value);
              const locked = !checked && selectedRoles.length >= 2;
              return (
                <label
                  key={option.value}
                  className={cn(
                    settingsRowClassName,
                    locked ? "cursor-not-allowed opacity-50" : "cursor-pointer"
                  )}
                >
                  <IconBadge icon={option.icon} />
                  <RowText title={USER_ROLE_LABELS[option.value]} />
                  <Checkbox
                    checked={checked}
                    disabled={locked}
                    onCheckedChange={() => toggleRole(option.value)}
                    aria-label={USER_ROLE_LABELS[option.value]}
                  />
                </label>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            Shown on your booking page as{" "}
            {selectedRoles.length > 0
              ? formatRoleList(selectedRoles)
              : "your role"}
            . Choose up to two. They share one calendar. Changing roles
            doesn&apos;t change how you charge clients.
          </p>
          {savedRoles.some((role) => usesLooks(role)) !==
          selectedRoles.some((role) => usesLooks(role)) ? (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              {selectedRoles.some((role) => usesLooks(role))
                ? "Makeup artists offer looks as well as styles. Styles for your other role stay available."
                : "Only makeup artists offer looks. Your current looks won't be shown to clients until you add that role back."}
            </p>
          ) : null}
          {savedRoles.some((role) => !usesLooks(role)) &&
          selectedRoles.length > 0 &&
          selectedRoles.every((role) => usesLooks(role)) ? (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Your current styles won&apos;t be shown to clients until you add
              that role back. Add your looks in Events & looks.
            </p>
          ) : null}
        </SettingsSection>
        <AlertDialog open={removeRolesOpen} onOpenChange={setRemoveRolesOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove {removedRoleLabels()}?</AlertDialogTitle>
              <AlertDialogDescription>
                Events and styles for {removedRoleLabels() || "that role"} stay
                saved, but clients won&apos;t see them until you add the role
                back or move them to a role you still offer.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep roles</AlertDialogCancel>
              <AlertDialogAction onClick={() => void saveChargeBy()}>
                Remove
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SettingsPanel>
    );
  }

  if (category === "travel-fee") {
    return (
      <SettingsPanel
        error={sectionError.travel}
        success={sectionSuccess.travel}
        saving={savingSection === "travel"}
        onSave={saveTravel}
      >
        <TravelSettingsFields
          form={travelForm}
          chargeBy={settings.charge_by}
          styleTerms={styleTerms}
        />
      </SettingsPanel>
    );
  }

  if (category === "payment-method") {
    return (
      <SettingsPanel
        error={sectionError.payment}
        success={sectionSuccess.payment}
        saving={savingSection === "payment"}
        disabled={uploadingQr}
        onSave={savePayment}
      >
        <SettingsSection title="How clients pay">
          <GlassRadioGroup
            value={paymentMethod}
            onValueChange={(value) => setPaymentMethod(value as PaymentMethod)}
          >
            <label className={cn(settingsRowClassName, "cursor-pointer")}>
              <IconBadge icon={IconBuildingBank} />
              <RowText
                title="Manual Transfer"
                description="Clients pay via your QR or bank transfer and upload a receipt. You verify payments in Bookings before the booking is confirmed."
              />
              <RadioGroupItem value="manual_transfer" aria-label="Manual Transfer" />
            </label>
            <label className={cn(settingsRowClassName, "cursor-pointer")}>
              <IconBadge icon={IconCreditCard} />
              <RowText
                title="Payment Gateway"
                description="Clients pay online with Stripe (card / FPX). Setup takes about 3 minutes and requires your SSM and Tax Identification Number."
              />
              <RadioGroupItem value="payment_gateway" aria-label="Payment Gateway" />
            </label>
          </GlassRadioGroup>
        </SettingsSection>

        {paymentMethod === "manual_transfer" ? (
          <SettingsSection title="Transfer details">
            <SettingsCard >
              <PaymentQrUpload
                value={qrImageUrl}
                onChange={setQrImageUrl}
                disabled={savingSection === "payment" || uploadingQr}
                onUploadingChange={setUploadingQr}
                onError={(message) =>
                  setSectionError((current) => ({
                    ...current,
                    payment: message ?? undefined,
                  }))
                }
              />
              <Field label="Payee / account name">
                <Input
                  className={inputClassName}
                  value={payeeName}
                  onChange={(event) => setPayeeName(event.target.value)}
                  placeholder="e.g. Your business name"
                />
              </Field>
              <Field label="Bank name">
                <Input
                  className={inputClassName}
                  value={bankName}
                  onChange={(event) => setBankName(event.target.value)}
                  placeholder="e.g. Maybank"
                />
              </Field>
              <Field label="Account number">
                <Input
                  className={inputClassName}
                  value={accountNumber}
                  onChange={(event) => setAccountNumber(event.target.value)}
                  placeholder="e.g. 1234 5678 9012"
                />
              </Field>
            </SettingsCard>
          </SettingsSection>
        ) : null}

        {paymentMethod === "payment_gateway" ? (
          <SettingsSection title="Stripe">
            <SettingsCard >
              <div className="flex items-center gap-3">
                <IconBadge icon={IconBrandStripe} />
                <RowText
                  title="Stripe account"
                  description={
                    stripeConnected
                      ? "Clients can pay you online."
                      : stripeSetupPhase === "verifying"
                        ? "Stripe is reviewing your details. You can enable Payment Gateway once this shows Connected."
                        : "Finish Stripe setup before enabling Payment Gateway. Clients cannot pay online until this is connected."
                  }
                />
                <Badge variant={stripeConnected ? "default" : "secondary"}>
                  {stripeStatusLabel(
                    stripeConnected,
                    hasStripeAccount,
                    stripeSetupPhase
                  )}
                </Badge>
              </div>
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="min-h-11"
                onClick={handleStripeConnect}
                disabled={connectingStripe}
              >
                {connectingStripe
                  ? "Opening Stripe..."
                  : stripeConnected
                    ? "Manage Stripe account"
                    : stripeSetupPhase === "verifying"
                      ? "Check Stripe status"
                      : "Set up Stripe"}
              </Button>
              <SettingsFeedback
                error={sectionError.payouts}
                success={sectionSuccess.payouts}
              />
            </SettingsCard>
          </SettingsSection>
        ) : null}

        <SettingsSection title="Balance due">
          <SettingsCard >
            <Field label="Days before the session">
              <Input
                className={inputClassName}
                type="number"
                min="0"
                step="1"
                value={balanceDueBefore}
                onChange={(event) => setBalanceDueBefore(event.target.value)}
              />
            </Field>
          </SettingsCard>
        </SettingsSection>
      </SettingsPanel>
    );
  }

  if (category === "invoice") {
    return (
      <SettingsPanel
        error={sectionError.invoice}
        success={sectionSuccess.invoice}
        saving={savingSection === "invoice"}
        disabled={uploadingLogo}
        onSave={saveInvoice}
      >
        <SettingsSection title="Company">
          <SettingsCard >
            <Field label="Company name">
              <Input
                className={inputClassName}
                value={companyName}
                onChange={(event) => setCompanyName(event.target.value)}
              />
            </Field>
            <Field label="Registration number (optional)">
              <Input
                className={inputClassName}
                value={companyReg}
                onChange={(event) => setCompanyReg(event.target.value)}
              />
            </Field>
          </SettingsCard>
        </SettingsSection>
        <SettingsSection title="Logo">
          <SettingsCard >
            <CompanyLogoUpload
              value={companyLogo}
              onChange={(url) => {
                void saveCompanyLogo(url);
              }}
              disabled={savingSection === "invoice"}
              onUploadingChange={setUploadingLogo}
              hint="JPEG, PNG, WebP, or GIF. Large images are compressed automatically. Cropped to a square. Saves automatically."
            />
          </SettingsCard>
        </SettingsSection>
        <SettingsSection title="Terms and conditions">
          <SettingsCard >
            <Textarea
              className={textareaClassName}
              value={terms}
              onChange={(event) => setTerms(event.target.value)}
              aria-label="Terms and conditions"
            />
          </SettingsCard>
        </SettingsSection>
      </SettingsPanel>
    );
  }

  if (category === "messages") {
    const reviewIsDefault =
      reviewTemplate.trim() === DEFAULT_REVIEW_REQUEST_TEMPLATE;
    const paymentLinkIsDefault =
      paymentLinkTemplate.trim() === DEFAULT_PAYMENT_LINK_TEMPLATE;
    const reviewPreview = buildReviewRequestMessage({
      clientName: "Aisyah Rahman",
      freelancerName,
      reviewUrl: "https://bridalync.com/you/review/...",
      template: reviewTemplate,
    });
    const paymentLinkPreview = buildPaymentLinkMessage({
      clientName: "Aisyah Rahman",
      freelancerName,
      paymentUrl: "https://bridalync.com/you/bookings/...",
      eventName: "Nikah & Sanding",
      bookingDate: "20th August 2026",
      template: paymentLinkTemplate,
    });

    return (
      <SettingsPanel
        error={sectionError.messages}
        success={sectionSuccess.messages}
        saving={savingSection === "messages"}
        onSave={saveMessages}
      >
        <SettingsSection title="Leave review">
          <SettingsCard >
            <p className="text-xs text-muted-foreground">
              Sent on WhatsApp when you tap Leave Review on a completed booking.
            </p>
            <Textarea
              ref={reviewTemplateRef}
              className={textareaClassName}
              value={reviewTemplate}
              maxLength={REVIEW_REQUEST_TEMPLATE_MAX_LENGTH}
              onChange={(event) => setReviewTemplate(event.target.value)}
              aria-label="Leave review message"
            />
            <div className="flex flex-wrap gap-2">
              {REVIEW_REQUEST_PLACEHOLDERS.map(({ token, description }) => (
                <button
                  key={token}
                  type="button"
                  title={description}
                  onClick={() => insertReviewPlaceholder(token)}
                  className="rounded-full border border-zinc-900/10 bg-white/40 px-2.5 py-1 font-mono text-xs backdrop-blur-sm hover:bg-white/60 dark:border-white/20 dark:bg-white/10 dark:hover:bg-white/15"
                >
                  {token}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Tap a placeholder to insert it. If you leave out {"{review_link}"},
              the link is added at the end.
            </p>
            <Button
              type="button"
              variant="outline"
              className="self-start"
              disabled={reviewIsDefault}
              onClick={() => setReviewTemplate(DEFAULT_REVIEW_REQUEST_TEMPLATE)}
            >
              Reset to default
            </Button>
          </SettingsCard>
        </SettingsSection>
        <SettingsSection title="Payment link">
          <SettingsCard >
            <p className="text-xs text-muted-foreground">
              Sent on WhatsApp when you share a payment link from booking
              details, including after you approve a request.
            </p>
            <Textarea
              ref={paymentLinkTemplateRef}
              className={textareaClassName}
              value={paymentLinkTemplate}
              maxLength={REVIEW_REQUEST_TEMPLATE_MAX_LENGTH}
              onChange={(event) => setPaymentLinkTemplate(event.target.value)}
              aria-label="Payment link message"
            />
            <div className="flex flex-wrap gap-2">
              {PAYMENT_LINK_PLACEHOLDERS.map(({ token, description }) => (
                <button
                  key={token}
                  type="button"
                  title={description}
                  onClick={() => insertPaymentLinkPlaceholder(token)}
                  className="rounded-full border border-zinc-900/10 bg-white/40 px-2.5 py-1 font-mono text-xs backdrop-blur-sm hover:bg-white/60 dark:border-white/20 dark:bg-white/10 dark:hover:bg-white/15"
                >
                  {token}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Tap a placeholder to insert it. If you leave out{" "}
              {PAYMENT_LINK_PLACEHOLDER}, the link is added at the end.
            </p>
            <Button
              type="button"
              variant="outline"
              className="self-start"
              disabled={paymentLinkIsDefault}
              onClick={() =>
                setPaymentLinkTemplate(DEFAULT_PAYMENT_LINK_TEMPLATE)
              }
            >
              Reset to default
            </Button>
          </SettingsCard>
        </SettingsSection>
        <SettingsSection title="Preview">
          <SettingsCard className="flex flex-col gap-4">
            <div>
              <p className="mb-1 text-xs font-medium text-muted-foreground">
                Leave review
              </p>
              <p className="text-sm break-words whitespace-pre-wrap">
                {reviewPreview}
              </p>
            </div>
            <div>
              <p className="mb-1 text-xs font-medium text-muted-foreground">
                Payment link
              </p>
              <p className="text-sm break-words whitespace-pre-wrap">
                {paymentLinkPreview}
              </p>
            </div>
          </SettingsCard>
        </SettingsSection>
      </SettingsPanel>
    );
  }

  if (category === "time-slots") {
    return (
      <SettingsPanel
        error={sectionError.time_slots}
        success={sectionSuccess.time_slots}
        saving={savingSection === "time_slots"}
        onSave={saveTimeSlots}
      >
        {scheduling === "dynamic" ? (
        <SettingsSection title="Working hours">
          <SettingsCard>
            <p className="text-xs text-muted-foreground">
              Clients pick a ready-by time inside these hours. Sessions must
              finish in time for you to get back home by the end time.
            </p>
            <Field label="From">
              <TimeField
                key={`start-${hoursVersion}`}
                className={inputClassName}
                defaultValue={workStart}
                ariaLabel="Working hours start"
                onValueChange={commitWorkStart}
              />
            </Field>
            <Field label="Until">
              <TimeField
                key={`end-${hoursVersion}`}
                className={inputClassName}
                defaultValue={workEnd}
                ariaLabel="Working hours end"
                onValueChange={commitWorkEnd}
              />
            </Field>
          </SettingsCard>
          {showWorkingHoursDuration ? (
            <SettingsCard>
              <Field label="Session duration (hours)">
                <Input
                  className={inputClassName}
                  type="number"
                  inputMode="decimal"
                  min="0.25"
                  max="12"
                  step="0.5"
                  value={sessionDurationHours}
                  onChange={(event) => setSessionDurationHours(event.target.value)}
                  placeholder="2"
                />
              </Field>
              <p className="text-xs text-muted-foreground">
                How long each session takes. Applied to every session.
              </p>
            </SettingsCard>
          ) : null}
          <SettingsCard>
            <Field label="Travel gap (minutes)">
              <Input
                className={inputClassName}
                type="number"
                min="0"
                step="1"
                value={travelBufferMinutes}
                onChange={(event) => setTravelBufferMinutes(event.target.value)}
                placeholder="30"
              />
            </Field>
            <p className="text-xs text-muted-foreground">
              Added to the drive between two locations. A request can still come in when the drive uses part of this gap. A drive that runs past the next start is not offered.
            </p>
          </SettingsCard>
        </SettingsSection>
        ) : (
        <SettingsSection title="Slots">
          <SettingsList>
            {timeSlots.map((slot, index) => (
              <div
                key={`${timeSlotsVersion}-${slot.id}`}
                className="flex items-center gap-2 py-3 pr-2 pl-4"
              >
                <IconBadge icon={IconClock} />
                <TimeField
                  className={cn(inputClassName, "min-w-0 flex-1 px-2")}
                  defaultValue={slot.startTime}
                  ariaLabel="Start time"
                  onValueChange={(startTime) =>
                    updateTimeSlot(index, { startTime })
                  }
                />
                <span className="text-muted-foreground"> - </span>
                <TimeField
                  className={cn(inputClassName, "min-w-0 flex-1 px-2")}
                  defaultValue={slot.endTime}
                  ariaLabel="End time"
                  onValueChange={(endTime) =>
                    updateTimeSlot(index, { endTime })
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="shrink-0"
                  disabled={timeSlots.length <= 1}
                  onClick={() =>
                    commitTimeSlots(
                      timeSlotsRef.current.filter((_, i) => i !== index)
                    )
                  }
                  aria-label="Remove time slot"
                >
                  <IconTrash className="size-4" />
                </Button>
              </div>
            ))}
            <button
              type="button"
              className={settingsRowClassName}
              onClick={() => {
                addedSlotCount.current += 1;
                commitTimeSlots([
                  ...timeSlotsRef.current,
                  timeSlotDraft(
                    { startTime: "09:00", endTime: "10:00" },
                    `slot-added-${addedSlotCount.current}`
                  ),
                ]);
              }}
            >
              <IconBadge icon={IconPlus} />
              <RowText title="Add slot" />
            </button>
          </SettingsList>
        </SettingsSection>
        )}

        <SettingsSection title="Morning call">
          <SettingsList >
            <label className={cn(settingsRowClassName, "cursor-pointer")}>
              <IconBadge icon={IconSunrise} />
              <RowText
                title="Charge for early sessions"
                description="Add a charge when a session starts before a set time."
              />
              <Switch
                checked={morningCallEnabled}
                onCheckedChange={setMorningCallEnabled}
              />
            </label>
          </SettingsList>
          {morningCallEnabled ? (
            <SettingsCard >
              <Field label="Sessions starting before">
                <TimeField
                  key={hoursVersion}
                  className={inputClassName}
                  defaultValue={morningCallBefore}
                  ariaLabel="Sessions starting before"
                  onValueChange={commitMorningCallBefore}
                />
              </Field>
              <Field label="Charge per session (RM)">
                <Input
                  className={inputClassName}
                  type="number"
                  min="0"
                  step="1"
                  value={morningCallPrice}
                  onChange={(event) => setMorningCallPrice(event.target.value)}
                  placeholder="50"
                />
              </Field>
              <ProcessingFeeHint
                amountRm={morningCallPrice}
                includeFixed={false}
              />
              <p className="text-xs text-muted-foreground">
                {scheduling === "dynamic"
                  ? "Charged when a session starts before this time. The charge is always included in the booking total."
                  : morningCallSlots.length > 0
                    ? `Charged on your ${morningCallSlots
                        .map((slot) => `${slot.startTime} - ${slot.endTime}`)
                        .join(", ")} slot${morningCallSlots.length === 1 ? "" : "s"}. The charge is always included in the booking total.`
                    : "None of your slots start before this time. The charge is always included in the booking total."}
              </p>
              <div className="mt-3">
                <p className="mb-2 text-sm font-medium text-foreground">
                  Morning call price
                </p>
                <GlassRadioGroup
                  value={morningCallShowPrice ? "show" : "hide"}
                  onValueChange={(value) =>
                    setMorningCallShowPrice(value === "show")
                  }
                >
                  <label
                    className={cn(settingsRowClassName, "cursor-pointer")}
                  >
                    <IconBadge icon={IconEye} />
                    <RowText
                      title="Show price"
                      description="Clients see a Morning call line on the booking quotation and invoice"
                    />
                    <RadioGroupItem value="show" aria-label="Show price" />
                  </label>
                  <label
                    className={cn(settingsRowClassName, "cursor-pointer")}
                  >
                    <IconBadge icon={IconEyeOff} />
                    <RowText
                      title="Hide price"
                      description="Morning call stays folded into the session or event price"
                    />
                    <RadioGroupItem value="hide" aria-label="Hide price" />
                  </label>
                </GlassRadioGroup>
              </div>
            </SettingsCard>
          ) : null}
        </SettingsSection>
      </SettingsPanel>
    );
  }

  return null;
}

