"use client";

import { PdfDownloadButton } from "@/components/dashboard/PdfDownloadButton";

export function InvoiceDownloadButton({
  bookingId,
  invoiceNumber,
  label,
  className,
}: {
  bookingId: string;
  invoiceNumber?: string;
  /** Visible text; omit for an icon-only button. */
  label?: string;
  className?: string;
}) {
  return (
    <PdfDownloadButton
      href={`/api/bookings/${encodeURIComponent(bookingId)}/invoice`}
      fallbackFilename={`invoice-${invoiceNumber ?? bookingId}.pdf`}
      idleLabel={
        invoiceNumber
          ? `Download invoice #${invoiceNumber}`
          : "Download invoice"
      }
      errorFallback="Couldn't download the invoice."
      readyHint="Invoice ready, tap to save"
      label={label}
      className={className}
    />
  );
}
