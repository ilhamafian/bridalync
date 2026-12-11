"use client";

import { format } from "date-fns";
import { Fragment } from "react";
import {
  IconBrandInstagram,
  IconFileTypePdf,
  IconMail,
  IconMapPin,
  IconPhone,
} from "@tabler/icons-react";

import { InvoiceDownloadButton } from "@/components/dashboard/InvoiceDownloadButton";
import { GlassCard } from "@/components/dashboard/GlassCard";
import { NavigateButton } from "@/components/dashboard/NavigateButton";
import { cn } from "@/lib/utils";
import {
  buildInstagramProfileUrl,
  getBookingParty,
  getBookingPax,
  isMoodboardPdfUrl,
} from "@/utils/booking/clientInfo";
import { formatRm } from "@/utils/booking/pricing";
import {
  formatImportedPaymentDate,
  hasRecordedImportedPayment,
} from "@/utils/booking/importedPayment";
import { isCalendarImport } from "@/schemas/bookingSchema";
import type { SerializedBooking } from "@/utils/booking/serializeBooking";
import { GOOGLE_IMPORT_CONTACT_EMAIL } from "@/utils/google/calendar";
import {
  describeSessionTravel,
  type SessionTravelEstimate,
} from "@/utils/booking/sessionTravel";
import { isNavigableLocation } from "@/utils/maps";
import { formatWalkInAddress } from "@/utils/session";
import {
  buildWhatsAppProfileUrl,
  formatWhatsAppDisplay,
} from "@/utils/socialLinks";

type BadgeVariant = "default" | "success" | "destructive" | "outline";

export function bookingStatusText(booking: SerializedBooking) {
  if (
    booking.depositVerificationStatus === "pending" &&
    booking.status === "pending"
  ) {
    return "Review deposit";
  }
  if (booking.depositVerificationStatus === "rejected") {
    return "Receipt rejected";
  }
  if (booking.balanceVerificationStatus === "pending") {
    return "Review balance";
  }

  switch (booking.status) {
    case "requested":
      return "Booking request";
    case "confirmed":
      return "Confirmed";
    case "completed":
      return "Completed";
    case "cancelled":
      return booking.requestDeclinedAt ? "Request declined" : "Cancelled";
    case "pending":
      return booking.requestApprovedAt
        ? "Approved · awaiting payment"
        : "Awaiting payment";
    case "enquiry":
      return "Enquiry";
    case "failed":
      return "Payment failed";
    case "expired":
      return "Expired";
    default:
      return booking.status;
  }
}

function statusBadgeVariant(status: SerializedBooking["status"]): BadgeVariant {
  switch (status) {
    case "confirmed":
      return "default";
    case "completed":
      return "success";
    case "cancelled":
    case "failed":
    case "expired":
      return "destructive";
    default:
      return "outline";
  }
}

export function bookingBadgeVariant(booking: SerializedBooking): BadgeVariant {
  if (
    booking.status === "requested" ||
    (booking.depositVerificationStatus === "pending" &&
      booking.status === "pending") ||
    booking.balanceVerificationStatus === "pending" ||
    booking.depositVerificationStatus === "rejected"
  ) {
    return "destructive";
  }
  return statusBadgeVariant(booking.status);
}

function formatTimeLabel(hhmm: string): string {
  const [hourRaw, minuteRaw] = hhmm.split(":");
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return hhmm;

  const period = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 || 12;
  return `${displayHour}:${String(minute).padStart(2, "0")} ${period}`;
}

function formatSessionDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "No date";
  return format(date, "EEEE, d MMMM yyyy");
}

function SessionTravelNote({
  status,
  estimate,
}: {
  status?: "loading" | "ready" | "error";
  estimate?: SessionTravelEstimate;
}) {
  if (!estimate || status !== "ready") return null;
  const copy = describeSessionTravel(estimate);
  if (!copy.summary && !copy.warning) return null;
  return (
    <div className="mt-1">
      {copy.summary ? <p className="text-muted-foreground">{copy.summary}</p> : null}
      {copy.warning ? (
        <p className="mt-1 text-amber-700 dark:text-amber-400">{copy.warning}</p>
      ) : null}
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
      {children}
    </p>
  );
}

export function BookingDetailsSections({
  booking,
  sectionClassName,
  sessionClassName = "rounded-lg border border-border/60 p-3",
  includePayment = true,
  travel,
}: {
  booking: SerializedBooking;
  sectionClassName?: string;
  sessionClassName?: string;
  /** False when the caller renders `BookingPaymentSection` elsewhere. */
  includePayment?: boolean;
  /** Drive into each session. Only the request review passes this. */
  travel?: {
    status: "loading" | "ready" | "error";
    sessions: SessionTravelEstimate[];
  };
}) {
  const phone = formatWhatsAppDisplay(
    booking.contact.country_code,
    booking.contact.mobile
  );
  const whatsappUrl = buildWhatsAppProfileUrl(
    booking.contact.country_code,
    booking.contact.mobile
  );
  const party = getBookingParty(booking);
  const pax = getBookingPax(booking);
  const bookerDetails = party[0]?.clientDetails ?? booking.clientDetails;

  return (
    <>
      <GlassCard className={sectionClassName}>
        <SectionLabel>Contact</SectionLabel>
        <div className="mt-1 flex flex-col gap-1 text-muted-foreground">
          <span className="text-foreground">
            {booking.contact.name}
            {pax > 1 ? (
              <span className="ml-1.5 text-muted-foreground">
                · {pax} people
              </span>
            ) : null}
          </span>
          {whatsappUrl && phone && phone !== "Not set" ? (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 hover:text-foreground"
            >
              <IconPhone className="size-4 shrink-0" />
              {phone}
            </a>
          ) : (
            <span>No phone number</span>
          )}
          {booking.contact.email &&
          booking.contact.email !== GOOGLE_IMPORT_CONTACT_EMAIL ? (
            <a
              href={`mailto:${booking.contact.email}`}
              className="inline-flex items-center gap-1.5 hover:text-foreground"
            >
              <IconMail className="size-4 shrink-0" />
              {booking.contact.email}
            </a>
          ) : null}
          {bookerDetails?.instagram ? (
            <a
              href={buildInstagramProfileUrl(bookerDetails.instagram)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 hover:text-foreground"
            >
              <IconBrandInstagram className="size-4 shrink-0" />@
              {bookerDetails.instagram}
            </a>
          ) : null}
        </div>
      </GlassCard>

      {booking.remarks ? (
        <GlassCard className={sectionClassName}>
          <SectionLabel>Remarks</SectionLabel>
          <p className="mt-1 whitespace-pre-wrap break-words text-foreground">
            {booking.remarks}
          </p>
        </GlassCard>
      ) : null}

      {party.map((member, index) => {
        const details = member.clientDetails;
        const answers = details?.answers ?? [];
        const moodboardUrls = details?.moodboardUrls ?? [];
        const hasDetails =
          Boolean(details?.instagram) ||
          answers.length > 0 ||
          moodboardUrls.length > 0;
        if (party.length === 1 && !hasDetails) return null;

        return (
          <GlassCard key={`${member.name}-${index}`} className={sectionClassName}>
            <SectionLabel>
              {party.length === 1
                ? "Client details"
                : index === 0
                  ? `${member.name} (booker)`
                  : member.name}
            </SectionLabel>
            {party.length > 1 && !hasDetails ? (
              <p className="mt-1 text-muted-foreground">No extra details</p>
            ) : null}
            {details?.instagram && index > 0 ? (
              <a
                href={buildInstagramProfileUrl(details.instagram)}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground"
              >
                <IconBrandInstagram className="size-4 shrink-0" />@
                {details.instagram}
              </a>
            ) : null}
            {answers.length > 0 ? (
              <dl className="mt-2 flex flex-col gap-2">
                {answers.map((item) => (
                  <div key={item.questionId}>
                    <dt className="text-muted-foreground">{item.title}</dt>
                    <dd className="break-words whitespace-pre-wrap">
                      {item.answer}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {moodboardUrls.length > 0 ? (
              <div className="mt-3">
                <p className="text-muted-foreground">Moodboard</p>
                <div className="mt-1.5 grid grid-cols-3 gap-2">
                  {moodboardUrls.map((url, fileIndex) => (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block aspect-square overflow-hidden rounded-md bg-muted"
                    >
                      {isMoodboardPdfUrl(url) ? (
                        <span className="flex size-full flex-col items-center justify-center gap-1 text-muted-foreground">
                          <IconFileTypePdf className="size-7 text-rose-900 dark:text-rose-400" />
                          <span className="text-xs">PDF {fileIndex + 1}</span>
                        </span>
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={url}
                          alt={`Moodboard photo ${fileIndex + 1}`}
                          className="size-full object-cover"
                        />
                      )}
                    </a>
                  ))}
                </div>
              </div>
            ) : null}
          </GlassCard>
        );
      })}

      <GlassCard className={sectionClassName}>
        <SectionLabel>Sessions</SectionLabel>
        {booking.sessions.length === 0 ? (
          <p className="mt-0.5 text-muted-foreground">No sessions</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-3">
            {booking.sessions.map((session, index) => (
              <li
                key={session.client_key ?? `${session.packageId}-${index}`}
                className={sessionClassName}
              >
                <p className="font-medium">
                  {session.name || `Session ${index + 1}`}
                </p>
                {session.styleName ? (
                  <p className="text-muted-foreground">{session.styleName}</p>
                ) : null}
                <p className="mt-1">{formatSessionDate(session.date)}</p>
                <p className="text-muted-foreground">
                  {formatTimeLabel(session.time_slot.startTime)} –{" "}
                  {formatTimeLabel(session.time_slot.endTime)}
                  {(session.slot_count ?? 1) > 1
                    ? ` · ${session.slot_count} slots`
                    : null}
                </p>
                {session.ready_by ? (
                  <p className="text-muted-foreground">
                    Ready by{" "}
                    <span className="font-medium text-foreground">
                      {formatTimeLabel(session.ready_by)}
                    </span>
                  </p>
                ) : null}
                <SessionTravelNote
                  status={travel?.status}
                  estimate={travel?.sessions[index]}
                />
                {session.location ? (
                  <p className="mt-1.5 flex items-start gap-1.5 text-muted-foreground">
                    <IconMapPin className="mt-0.5 size-4 shrink-0" />
                    <span>
                      {formatWalkInAddress(session.location, session.walk_in)}
                    </span>
                  </p>
                ) : (
                  <p className="mt-1.5 text-muted-foreground">
                    No location yet
                  </p>
                )}
                <NavigateButton
                  lat={session.location?.location.lat ?? 0}
                  lng={session.location?.location.lng ?? 0}
                  disabled={!isNavigableLocation(session.location ?? null)}
                  className="mt-3 ml-auto flex w-1/3 min-w-fit"
                />
              </li>
            ))}
          </ul>
        )}
      </GlassCard>

      {includePayment ? (
        <BookingPaymentSection booking={booking} className={sectionClassName} />
      ) : null}
    </>
  );
}

export function BookingPaymentSection({
  booking,
  className,
}: {
  booking: SerializedBooking;
  className?: string;
}) {
  const imported = isCalendarImport(booking.source);
  const recorded = hasRecordedImportedPayment(booking);
  const showInvoice =
    (booking.status === "confirmed" || booking.status === "completed") &&
    (!imported || recorded);

  return (
    <GlassCard className={className}>
      <div className="flex items-center justify-between gap-3">
        <SectionLabel>Payment</SectionLabel>
        {showInvoice ? (
          <InvoiceDownloadButton
            bookingId={booking._id}
            label="Invoice"
            className="-my-1"
          />
        ) : null}
      </div>
      {imported ? (
        recorded ? (
          <ImportedPaymentSummary booking={booking} />
        ) : (
          <p className="mt-0.5 text-muted-foreground">
            No payment recorded yet. Edit this booking to add the amount and
            the date it was paid.
          </p>
        )
      ) : (
        <PriceBreakdown booking={booking} />
      )}
    </GlassCard>
  );
}

function ImportedPaymentSummary({ booking }: { booking: SerializedBooking }) {
  const { invoice } = booking;
  const balancePaidRm = booking.balancePaidRm ?? 0;
  const depositRm =
    balancePaidRm > 0
      ? invoice.totalRm - balancePaidRm
      : invoice.depositRm;
  const paidOn = formatImportedPaymentDate(booking.depositPaidAt);
  const balanceOn = formatImportedPaymentDate(booking.balancePaidAt);
  const settledDeposit = balancePaidRm > 0;
  const depositOutstanding =
    booking.paymentOption === "deposit" && invoice.balanceRm > 0;

  return (
    <div className="mt-2 flex flex-col gap-2">
      <PriceRow label="Total" amountRm={invoice.totalRm} emphasis />
      {settledDeposit ? (
        <>
          <PriceRow
            label="Deposit"
            detail={paidOn ? `Paid ${paidOn}` : undefined}
            amountRm={depositRm}
          />
          <PriceRow
            label="Balance"
            detail={balanceOn ? `Paid ${balanceOn}` : undefined}
            amountRm={balancePaidRm}
          />
        </>
      ) : depositOutstanding && invoice.depositRm > 0 ? (
        <>
          <PriceRow
            label="Deposit"
            detail={paidOn ? `Paid ${paidOn}` : undefined}
            amountRm={invoice.depositRm}
          />
          <PriceRow label="Balance remaining" amountRm={invoice.balanceRm} />
        </>
      ) : invoice.depositRm > 0 ? (
        <p className="text-muted-foreground">
          {paidOn ? `Paid in full on ${paidOn}` : "Paid in full"}
        </p>
      ) : (
        <p className="text-muted-foreground">Nothing paid yet</p>
      )}
    </div>
  );
}

function PriceRow({
  label,
  detail,
  amountRm,
  emphasis = false,
}: {
  label: string;
  detail?: string;
  amountRm: number;
  emphasis?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className={emphasis ? "font-semibold" : undefined}>{label}</p>
        {detail ? (
          <p className="text-xs text-muted-foreground">{detail}</p>
        ) : null}
      </div>
      <p
        className={cn(
          "shrink-0 tabular-nums",
          emphasis && "font-semibold"
        )}
      >
        {formatRm(amountRm)}
      </p>
    </div>
  );
}

function PriceBreakdown({ booking }: { booking: SerializedBooking }) {
  const { invoice } = booking;
  const breakdown = invoice.breakdown;
  const isDeposit =
    booking.paymentOption === "deposit" && invoice.balanceRm > 0;
  const paidOn = formatImportedPaymentDate(booking.depositPaidAt);

  return (
    <div className="mt-2 flex flex-col gap-3">
      {breakdown ? (
        <div className="flex flex-col gap-2">
          {breakdown.sessions
            .filter((item) => item.sessionKey == null)
            .map((item, index) => {
              const styleExtras = item.styleExtras ?? [];
              const styleExtrasRm = styleExtras.reduce(
                (sum, extra) => sum + extra.amountRm,
                0
              );
              return (
                <Fragment key={`${item.label}-${index}`}>
                  <PriceRow
                    label={item.label}
                    detail="Event"
                    amountRm={item.amountRm - styleExtrasRm}
                  />
                  {styleExtras.map((extra, extraIndex) => (
                    <PriceRow
                      key={`${extra.label}-${extraIndex}`}
                      label={extra.label}
                      detail="Style extra · client sees it in the event price"
                      amountRm={extra.amountRm}
                    />
                  ))}
                </Fragment>
              );
            })}
          {booking.sessions.map((session, index) => {
            const price = breakdown.sessions.find(
              (item) =>
                item.sessionKey != null &&
                item.sessionKey === session.client_key
            );
            if (!price) return null;
            const name = session.name || `Session ${index + 1}`;
            return (
              <PriceRow
                key={session.client_key ?? `${session.packageId}-${index}`}
                label={name}
                detail={price.label !== name ? price.label : undefined}
                amountRm={price.amountRm}
              />
            );
          })}
          {breakdown.addOns.map((addOn, index) => (
            <PriceRow
              key={`${addOn.label}-${index}`}
              label={addOn.label}
              detail="Add-on"
              amountRm={addOn.amountRm}
            />
          ))}
          <PriceRow label="Travel fee" amountRm={breakdown.travelFeeRm} />
          {breakdown.discountRm ? (
            <PriceRow label="Discount" amountRm={-breakdown.discountRm} />
          ) : null}
          {breakdown.processingFeeRm ? (
            <p className="text-xs text-muted-foreground">
              Prices include {formatRm(breakdown.processingFeeRm)} in fees.
            </p>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {invoice.lineItems.map((item, index) => (
            <PriceRow
              key={`${item.label}-${index}`}
              label={item.label}
              amountRm={item.amountRm}
            />
          ))}
          <p className="text-xs text-muted-foreground">
            Saved before itemised pricing. Any travel fee is included in the
            first item.
          </p>
        </div>
      )}

      <div className="flex flex-col gap-2 border-t border-border/60 pt-3">
        <PriceRow label="Total" amountRm={invoice.totalRm} emphasis />
        {isDeposit ? (
          <>
            <PriceRow
              label="Deposit"
              detail={paidOn ? `Paid ${paidOn}` : undefined}
              amountRm={invoice.depositRm}
            />
            <PriceRow label="Balance remaining" amountRm={invoice.balanceRm} />
          </>
        ) : (
          <p className="text-muted-foreground">
            {paidOn ? `Paid in full on ${paidOn}` : "Full payment"}
          </p>
        )}
        {booking.paymentChannel === "manual_transfer" ? (
          <p className="text-muted-foreground">Manual transfer</p>
        ) : null}
      </div>
    </div>
  );
}
