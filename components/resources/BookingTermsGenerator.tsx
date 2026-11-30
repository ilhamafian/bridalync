"use client";

import Link from "next/link";
import { useId, useRef, useState, type ReactNode } from "react";

import { LiquidGlass } from "@/components/ui/liquid-glass";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { useOpenWaitlistDialog } from "@/components/landing/landing-waitlist-form";
import { cn } from "@/lib/utils";
import {
  BOOKING_TERMS_FILENAME,
  buildBookingTerms,
  buildBookingTermsDocument,
  defaultBookingTermsInput,
  isBookingTermsReady,
  type BookingTermsDocument,
  type BookingTermsInput,
} from "@/utils/resources/bookingTerms";

export type ResourceViewer = "signed-out" | "onboarding" | "ready";

const fieldClassName = cn(
  "h-12 w-full rounded-xl border border-white/15 bg-black/40 px-3 text-base text-white",
  "placeholder:text-white/40",
  "outline-none focus-visible:ring-2 focus-visible:ring-white/40"
);

const outlineButtonClassName =
  "inline-flex h-11 items-center justify-center rounded-full border border-white/20 px-4 text-sm text-white transition-colors hover:bg-white/10 disabled:pointer-events-none disabled:opacity-40";

export function BookingTermsGenerator({ viewer }: { viewer: ResourceViewer }) {
  const [input, setInput] = useState(defaultBookingTermsInput);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);

  const document = buildBookingTermsDocument(input);
  const text = buildBookingTerms(input);
  const ready = isBookingTermsReady(input);

  function edit(recipe: (current: BookingTermsInput) => BookingTermsInput) {
    setDownloadError(null);
    setInput(recipe);
  }

  async function copyTerms() {
    if (!ready) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopyError(null);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
      setCopyError("Copy didn't work in this browser. Download the file instead.");
    }
  }

  async function onLogo(file: File | undefined) {
    setLogoError(null);
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setLogoError("Use a PNG or JPG logo.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setLogoError("That logo is too large. Use an image under 8 MB.");
      return;
    }
    try {
      setLogoUrl(await logoToPng(file));
    } catch {
      setLogoError("Couldn't read that image. Use a PNG or JPG.");
    }
  }

  async function downloadTerms() {
    if (!ready || downloading) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      const response = await fetch("/api/resources/booking-terms/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...document, logoPngBase64: logoUrl }),
      });
      if (!response.ok) {
        setDownloadError("Couldn't create the PDF. Try again.");
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement("a");
      link.href = url;
      link.download = BOOKING_TERMS_FILENAME;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setDownloadError("Couldn't create the PDF. Try again.");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] lg:items-start">
      <div>
        <Link
          href="/resources"
          className="text-sm text-zinc-400 transition-colors hover:text-white"
        >
          Resource Center
        </Link>
        <h1 className="mt-3 font-serif text-4xl tracking-tight text-white md:text-5xl">
          Terms & Conditions Generator
        </h1>
        <p className="mt-3 max-w-md text-sm leading-relaxed text-zinc-300">
          This is a starting template for Malaysian glam teams, not legal
          advice. It is written for makeup and hijab styling. Turn a section
          off to leave it out.
        </p>

        <div className="mt-8 space-y-3">
          <section className="space-y-4 rounded-2xl border border-white/10 bg-white/5 p-4">
            <TextField
              label="Business name"
              required
              value={input.businessName}
              maxLength={120}
              onChange={(businessName) =>
                edit((current) => ({ ...current, businessName }))
              }
            />
            <TextField
              label="Business registration (SSM)"
              hint="Optional."
              value={input.registration}
              maxLength={40}
              onChange={(registration) =>
                edit((current) => ({ ...current, registration }))
              }
            />
            <div>
              <FieldLabel>Business logo</FieldLabel>
              <div className="flex items-center gap-3">
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={logoUrl}
                    alt=""
                    className="h-14 w-14 rounded-lg bg-white object-contain p-1"
                  />
                ) : null}
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className={outlineButtonClassName}
                >
                  {logoUrl ? "Replace logo" : "Upload logo"}
                </button>
                {logoUrl ? (
                  <button
                    type="button"
                    onClick={() => {
                      setLogoUrl(null);
                      setLogoError(null);
                      if (logoInputRef.current) logoInputRef.current.value = "";
                    }}
                    className="text-sm text-zinc-300 underline"
                  >
                    Remove
                  </button>
                ) : null}
              </div>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(event) => {
                  void onLogo(event.target.files?.[0]);
                }}
              />
              {logoError ? (
                <p className="mt-1.5 text-xs text-rose-200">{logoError}</p>
              ) : (
                <p className="mt-1.5 text-xs text-zinc-400">
                  Optional. Shown at the top right of the terms.
                </p>
              )}
            </div>
          </section>

          <ToggleSection
            title="Cancellation"
            description="How a client cancels, and what happens to money already paid."
            checked={input.cancellation.enabled}
            onCheckedChange={(enabled) =>
              edit((current) => ({
                ...current,
                cancellation: { ...current.cancellation, enabled },
              }))
            }
          >
            <div className="space-y-4">
              <InlineSwitch
                label="Keep the deposit if they cancel inside the window"
                checked={input.cancellation.depositForfeitureEnabled}
                onCheckedChange={(depositForfeitureEnabled) =>
                  edit((current) => ({
                    ...current,
                    cancellation: {
                      ...current.cancellation,
                      depositForfeitureEnabled,
                    },
                  }))
                }
              />
              {input.cancellation.depositForfeitureEnabled ? (
                <NumberField
                  label="Cancellation window (days)"
                  integer
                  value={input.cancellation.forfeitureWindowDays}
                  onChange={(forfeitureWindowDays) =>
                    edit((current) => ({
                      ...current,
                      cancellation: {
                        ...current.cancellation,
                        forfeitureWindowDays,
                      },
                    }))
                  }
                />
              ) : null}
            </div>
          </ToggleSection>

          <ToggleSection
            title="Late arrival"
            description="Grace period and a waiting charge after that."
            checked={input.lateArrival.enabled}
            onCheckedChange={(enabled) =>
              edit((current) => ({
                ...current,
                lateArrival: { ...current.lateArrival, enabled },
              }))
            }
          >
            <NumberField
              label="Grace period (minutes)"
              integer
              value={input.lateArrival.gracePeriodMinutes}
              onChange={(gracePeriodMinutes) =>
                edit((current) => ({
                  ...current,
                  lateArrival: { ...current.lateArrival, gracePeriodMinutes },
                }))
              }
            />
            <NumberField
              label="Waiting fee (RM)"
              value={input.lateArrival.feeAmount}
              onChange={(feeAmount) =>
                edit((current) => ({
                  ...current,
                  lateArrival: { ...current.lateArrival, feeAmount },
                }))
              }
            />
            <NumberField
              label="Charged every (minutes)"
              integer
              value={input.lateArrival.intervalMinutes}
              onChange={(intervalMinutes) =>
                edit((current) => ({
                  ...current,
                  lateArrival: { ...current.lateArrival, intervalMinutes },
                }))
              }
            />
          </ToggleSection>

          <ToggleSection
            title="Morning call"
            description="A surcharge for appointments that start early."
            checked={input.morningCall.enabled}
            onCheckedChange={(enabled) =>
              edit((current) => ({
                ...current,
                morningCall: { ...current.morningCall, enabled },
              }))
            }
          >
            <label className="block">
              <FieldLabel>Sessions starting before</FieldLabel>
              <input
                type="time"
                value={input.morningCall.cutoffTime}
                onChange={(event) =>
                  edit((current) => ({
                    ...current,
                    morningCall: {
                      ...current.morningCall,
                      cutoffTime: event.target.value,
                    },
                  }))
                }
                className={fieldClassName}
              />
            </label>
            <NumberField
              label="Morning-call fee (RM)"
              value={input.morningCall.feeAmount}
              onChange={(feeAmount) =>
                edit((current) => ({
                  ...current,
                  morningCall: { ...current.morningCall, feeAmount },
                }))
              }
            />
            <ChoiceField
              label="Charge"
              value={input.morningCall.chargeBasis}
              onChange={(chargeBasis) =>
                edit((current) => ({
                  ...current,
                  morningCall: { ...current.morningCall, chargeBasis },
                }))
              }
              options={[
                { value: "per_booking", label: "Per booking" },
                { value: "per_person", label: "Per person" },
              ]}
            />
          </ToggleSection>

          <ToggleSection
            title="Travel"
            description="A travel charge added to the booking."
            checked={input.travel.enabled}
            onCheckedChange={(enabled) =>
              edit((current) => ({
                ...current,
                travel: { ...current.travel, enabled },
              }))
            }
          >
            <ChoiceField
              label="How you charge"
              value={input.travel.chargeMethod}
              onChange={(chargeMethod) =>
                edit((current) => ({
                  ...current,
                  travel: { ...current.travel, chargeMethod },
                }))
              }
              options={[
                { value: "flat", label: "Fixed fee" },
                { value: "distance", label: "Per km" },
                { value: "quoted", label: "Quoted individually" },
              ]}
            />
            {input.travel.chargeMethod !== "quoted" ? (
              <NumberField
                label={
                  input.travel.chargeMethod === "distance"
                    ? "Fee per km (RM)"
                    : "Travel fee (RM)"
                }
                value={input.travel.feeAmount}
                onChange={(feeAmount) =>
                  edit((current) => ({
                    ...current,
                    travel: { ...current.travel, feeAmount },
                  }))
                }
              />
            ) : null}
            <div className="space-y-3">
              <FieldLabel>Charged separately</FieldLabel>
              <CheckRow
                label="Tolls"
                checked={input.travel.includeTolls}
                onCheckedChange={(includeTolls) =>
                  edit((current) => ({
                    ...current,
                    travel: { ...current.travel, includeTolls },
                  }))
                }
              />
              <CheckRow
                label="Parking"
                checked={input.travel.includeParking}
                onCheckedChange={(includeParking) =>
                  edit((current) => ({
                    ...current,
                    travel: { ...current.travel, includeParking },
                  }))
                }
              />
              <CheckRow
                label="Accommodation"
                checked={input.travel.includeAccommodation}
                onCheckedChange={(includeAccommodation) =>
                  edit((current) => ({
                    ...current,
                    travel: { ...current.travel, includeAccommodation },
                  }))
                }
              />
            </div>
          </ToggleSection>

          <p className="px-1 text-sm leading-relaxed text-zinc-400">
            Booking confirmation, rescheduling, services, preparation,
            allergies, artist cancellation, photography, hygiene, quality,
            amendments, and acceptance are always included.
          </p>
        </div>
      </div>

      <div className="lg:sticky lg:top-24">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={copyTerms}
            disabled={!ready}
            className="rounded-full disabled:opacity-40"
          >
            <LiquidGlass
              tint={0.2}
              className="text-white shadow-[0_10px_40px_rgb(0_0_0/0.18),inset_0_1px_0_rgb(255_255_255/0.45)]"
              contentClassName="px-5 py-2.5 text-sm font-medium"
            >
              {copied ? "Copied" : "Copy"}
            </LiquidGlass>
          </button>
          <button
            type="button"
            onClick={() => void downloadTerms()}
            disabled={!ready || downloading}
            className={outlineButtonClassName}
          >
            {downloading ? "Preparing PDF" : "Download PDF"}
          </button>
        </div>

        <div className="mt-4 space-y-3" aria-live="polite">
          {!ready ? (
            <p className="text-sm text-zinc-300">
              Add your business name and any missing amounts before you copy
              or download.
            </p>
          ) : null}
          {copyError ? <p className="text-sm text-rose-200">{copyError}</p> : null}
          {downloadError ? (
            <p className="text-sm text-rose-200">{downloadError}</p>
          ) : null}
          {viewer === "signed-out" ? <SignedOutPanel /> : null}
        </div>

        <TermsPreview
          document={document}
          logoUrl={logoUrl}
        />
      </div>
    </div>
  );
}

function SignedOutPanel() {
  const openWaitlist = useOpenWaitlistDialog();

  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
      <p className="text-sm leading-relaxed text-zinc-200">
        Clients agree to these terms before they confirm a booking on
        Bridalync.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={openWaitlist} className="rounded-full">
          <LiquidGlass
            tint={0.2}
            className="text-white shadow-[0_10px_40px_rgb(0_0_0/0.18),inset_0_1px_0_rgb(255_255_255/0.45)]"
            contentClassName="px-5 py-2.5 text-sm font-medium"
          >
            Join the waitlist
          </LiquidGlass>
        </button>
        <Link href="/auth" className="text-sm text-white underline">
          Log in
        </Link>
      </div>
    </div>
  );
}

function ToggleSection({
  title,
  description,
  checked,
  onCheckedChange,
  children,
}: {
  title: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  children?: ReactNode;
}) {
  const id = useId();

  return (
    <section className="rounded-2xl border border-white/10 bg-white/5 p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <label htmlFor={id} className="text-sm font-medium text-white">
            {title}
          </label>
          <p className="mt-1 text-sm leading-relaxed text-zinc-400">
            {description}
          </p>
        </div>
        <Switch
          id={id}
          checked={checked}
          onCheckedChange={onCheckedChange}
          aria-label={title}
        />
      </div>
      {checked && children ? <div className="mt-4 space-y-4">{children}</div> : null}
    </section>
  );
}

function InlineSwitch({
  label,
  checked,
  onCheckedChange,
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const id = useId();

  return (
    <div className="flex items-center justify-between gap-4">
      <label htmlFor={id} className="text-sm text-zinc-200">
        {label}
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

function FieldLabel({ children }: { children: ReactNode }) {
  return <span className="mb-1.5 block text-sm text-zinc-300">{children}</span>;
}

function NumberField({
  label,
  hint,
  value,
  onChange,
  integer = false,
  placeholder,
}: {
  label: string;
  hint?: string;
  value: number | null;
  onChange: (value: number | null) => void;
  integer?: boolean;
  placeholder?: string;
}) {
  const id = useId();
  const [text, setText] = useState(value == null ? "" : String(value));
  const pattern = integer ? /^\d{0,4}$/ : /^\d*\.?\d{0,2}$/;

  return (
    <label htmlFor={id} className="block">
      <FieldLabel>{label}</FieldLabel>
      <input
        id={id}
        inputMode={integer ? "numeric" : "decimal"}
        value={text}
        placeholder={placeholder}
        onChange={(event) => {
          const next = event.target.value;
          if (!pattern.test(next)) return;
          setText(next);
          if (next === "" || next === ".") {
            onChange(null);
            return;
          }
          const parsed = Number(next);
          onChange(Number.isFinite(parsed) ? parsed : null);
        }}
        onBlur={() => {
          if (text === "" || text === ".") {
            setText("");
            onChange(null);
            return;
          }
          const parsed = Number(text);
          if (!Number.isFinite(parsed)) {
            setText("");
            onChange(null);
            return;
          }
          setText(String(parsed));
          onChange(parsed);
        }}
        className={fieldClassName}
      />
      {hint ? <p className="mt-1.5 text-xs text-zinc-400">{hint}</p> : null}
    </label>
  );
}

function ChoiceField<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
}) {
  const id = useId();

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm text-zinc-300">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
        className={fieldClassName}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function TextField({
  label,
  value,
  onChange,
  hint,
  required = false,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  required?: boolean;
  maxLength?: number;
}) {
  const id = useId();

  return (
    <label htmlFor={id} className="block">
      <FieldLabel>
        {label}
        {required ? <span className="text-rose-200"> *</span> : null}
      </FieldLabel>
      <input
        id={id}
        value={value}
        required={required}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
        className={fieldClassName}
      />
      {hint ? <p className="mt-1.5 text-xs text-zinc-400">{hint}</p> : null}
    </label>
  );
}

function TermsPreview({
  document,
  logoUrl,
}: {
  document: BookingTermsDocument;
  logoUrl: string | null;
}) {
  return (
    <article className="mt-4 max-h-[70dvh] overflow-y-auto rounded-2xl bg-[#fffdf8] p-6 font-sans text-base leading-7 text-[#1c1412] shadow-xl [overflow-anchor:none] sm:p-8 lg:max-h-[calc(100dvh-10rem)]">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[1.35rem] leading-snug font-semibold tracking-tight">
            {document.title}
          </h2>
          {document.businessName ? (
            <p className="mt-4 text-base font-semibold">{document.businessName}</p>
          ) : null}
          {document.registration ? (
            <p className="text-sm text-[#5c4a46]">{document.registration}</p>
          ) : null}
        </div>
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={logoUrl}
            alt=""
            className="h-16 w-16 shrink-0 object-contain"
          />
        ) : null}
      </header>
      <p className="mt-6 text-base leading-7">{document.intro}</p>
      <div className="mt-6 space-y-6">
        {document.clauses.map((clause, index) => (
          <section key={clause.title}>
            <h3 className="text-base leading-6 font-semibold">
              {index + 1}. {clause.title}
            </h3>
            <div className="mt-2 space-y-3">
              {clause.paragraphs.map((paragraph, paragraphIndex) => (
                <p key={paragraphIndex} className="text-base leading-7">
                  {paragraph}
                </p>
              ))}
            </div>
          </section>
        ))}
      </div>
    </article>
  );
}

async function logoToPng(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const maxEdge = 480;
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = window.document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("Canvas is unavailable.");
  }
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return canvas.toDataURL("image/png");
}

function CheckRow({
  label,
  checked,
  onCheckedChange,
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const id = useId();

  return (
    <label htmlFor={id} className="flex items-center gap-3 text-sm text-zinc-200">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(next) => onCheckedChange(next === true)}
      />
      {label}
    </label>
  );
}
