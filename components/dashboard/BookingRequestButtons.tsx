"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { IconAlertTriangle, IconBrandWhatsapp, IconCheck, IconX } from "@tabler/icons-react";

import { formatScheduleDate } from "@/components/dashboard/HomeBookingCard";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  buildPaymentLinkWhatsAppUrl,
  type PaymentLinkMessaging,
} from "@/utils/booking/messages";
import type { SerializedBooking } from "@/utils/booking/serializeBooking";

export function formatCompetingRequests(count: number) {
  return `${count} other request ${count === 1 ? "" : "s"}`;
}

/**
 * A booked client or open request a day away across an out-of-state session (travel day); approving never cancels or
 * declines it.
 */
export type BookedClash = { booking: SerializedBooking; date: Date | string };

export function formatBookedClashes(clashes: BookedClash[]) {
  return clashes
    .map(
      ({ booking, date }) =>
        `${booking.contact.name} (${formatScheduleDate(String(date))}${
          booking.status === "requested" ? " · request" : ""
        })`
    )
    .join(", ");
}

export const TRAVEL_CLASH_HINT =
  "These are the day before or after an out-of-state session, so travel might be tight. Approving won't cancel or decline them.";

/** Decline / Approve for a booking request, each behind a confirm dialog. */
export function BookingRequestButtons({
  booking,
  competingCount,
  bookedClashes = [],
  paymentLinkMessaging,
  onBookingUpdated,
  onBookingsDeclined,
  className,
}: {
  booking: SerializedBooking;
  competingCount: number;
  bookedClashes?: BookedClash[];
  paymentLinkMessaging?: PaymentLinkMessaging;
  onBookingUpdated?: (booking: SerializedBooking) => void;
  onBookingsDeclined?: (ids: string[]) => void;
  className?: string;
}) {
  const router = useRouter();
  const [working, setWorking] = useState<"approve" | "decline" | null>(null);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [approveOpen, setApproveOpen] = useState(false);
  const [manualSendOpen, setManualSendOpen] = useState(false);
  const [approvedBooking, setApprovedBooking] = useState<SerializedBooking | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const competingLabel = formatCompetingRequests(competingCount);

  function whatsAppUrlFor(bookingToMessage: SerializedBooking) {
    const { appUrl, freelancerName, paymentLinkTemplate } =
      paymentLinkMessaging ?? {};
    if (!appUrl?.trim()) return null;
    return buildPaymentLinkWhatsAppUrl(bookingToMessage, {
      appUrl: appUrl.trim(),
      freelancerName: freelancerName?.trim() || bookingToMessage.freelancerUsername,
      template: paymentLinkTemplate,
    });
  }

  async function respond(action: "approve" | "decline") {
    if (working) return;
    setWorking(action);
    setError(null);
    try {
      const send = () =>
        fetch(`/api/bookings/${encodeURIComponent(booking._id)}/request`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        });
      // Phones drop the connection when the app is backgrounded mid-request; answering again is a no-op server-side.
      const response = await send().catch(() => send());
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(
          typeof data.error === "string" ? data.error : "Could not update the request."
        );
        return;
      }
      if (data.booking) onBookingUpdated?.(data.booking as SerializedBooking);
      if (Array.isArray(data.declinedIds) && data.declinedIds.length > 0) {
        onBookingsDeclined?.(data.declinedIds as string[]);
      }
      setDeclineOpen(false);
      setApproveOpen(false);
      if (action === "approve" && data.booking) {
        setApprovedBooking(data.booking as SerializedBooking);
        setManualSendOpen(true);
      }
      router.refresh();
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setWorking(null);
    }
  }

  const manualWhatsAppUrl = approvedBooking ? whatsAppUrlFor(approvedBooking) : null;

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      <div className="grid grid-cols-2 gap-2">
        <AlertDialog
          open={declineOpen}
          onOpenChange={(next) => {
            if (working) return;
            setDeclineOpen(next);
          }}
        >
          <AlertDialogTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="min-h-11 gap-2"
              disabled={working !== null}
            >
              <IconX className="size-5" />
              Decline
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Decline this request?</AlertDialogTitle>
              <AlertDialogDescription>
                {booking.contact.name} will get a WhatsApp message saying you
                can&apos;t take this booking.
              </AlertDialogDescription>
            </AlertDialogHeader>
            {error ? <p className="text-xs text-destructive">{error}</p> : null}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={working !== null}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={working !== null}
                onClick={(event) => {
                  event.preventDefault();
                  void respond("decline");
                }}
              >
                {working === "decline" ? "Declining…" : "Decline"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <Button
          type="button"
          size="lg"
          className="min-h-11 gap-2"
          disabled={working !== null}
          onClick={() => setApproveOpen(true)}
        >
          <IconCheck className="size-5" />
          {working === "approve" ? "Approving…" : "Approve"}
        </Button>
        <AlertDialog
          open={approveOpen}
          onOpenChange={(next) => {
            if (working) return;
            setApproveOpen(next);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Approve {booking.contact.name}?</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="flex flex-col gap-2">
                  <p>
                    The slot will be held for them and they&apos;ll need to pay to
                    confirm the booking.
                  </p>
                  <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-amber-900 dark:text-amber-200">
                    Meta is reviewing our automatic approval WhatsApp template, so
                    it may not reach the client right now. After you approve, send
                    the payment link to {booking.contact.name} yourself on WhatsApp.
                  </p>
                  {competingCount > 0 ? (
                    <p>
                      {competingLabel} for the same slot will be declined
                      automatically, and those clients will get a WhatsApp
                      message saying you can&apos;t take their booking.
                    </p>
                  ) : null}
                  {bookedClashes.length > 0 ? (
                    <p className="flex gap-1.5 text-amber-700 dark:text-amber-400">
                      <IconAlertTriangle className="mt-0.5 size-4 shrink-0" />
                      <span>
                        This might clash with your schedule:{" "}
                        {formatBookedClashes(bookedClashes)}. {TRAVEL_CLASH_HINT}
                      </span>
                    </p>
                  ) : null}
                  {booking.scheduleWarnings?.length ? (
                    <p className="flex gap-1.5 text-amber-700 dark:text-amber-400">
                      <IconAlertTriangle className="mt-0.5 size-4 shrink-0" />
                      <span>
                        Travel to this booking may be tight. Approving does not decline it.
                      </span>
                    </p>
                  ) : null}
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            {error ? <p className="text-xs text-destructive">{error}</p> : null}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={working !== null}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={working !== null}
                onClick={(event) => {
                  event.preventDefault();
                  void respond("approve");
                }}
              >
                {working === "approve" ? "Approving…" : "Approve"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>

      <AlertDialog
        open={manualSendOpen}
        onOpenChange={(next) => {
          setManualSendOpen(next);
          if (!next) setApprovedBooking(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Request approved</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="flex flex-col gap-2">
                <p>
                  {approvedBooking?.contact.name ?? booking.contact.name} is
                  waiting to pay. Meta&apos;s approval WhatsApp template is still
                  in review, so please send the payment link yourself.
                </p>
                {!manualWhatsAppUrl ? (
                  <p className="text-amber-700 dark:text-amber-400">
                    This client has no phone number on the booking. Add one in
                    booking details, then use Send payment link.
                  </p>
                ) : null}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col gap-2 sm:flex-row">
            <AlertDialogCancel>Done</AlertDialogCancel>
            {manualWhatsAppUrl ? (
              <Button asChild size="lg" className="min-h-11 gap-2">
                <a
                  href={manualWhatsAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <IconBrandWhatsapp className="size-5" />
                  Send payment link
                </a>
              </Button>
            ) : null}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}