/** Malaysian tax records are kept for 7 years after the year they relate to. */
export const BOOKING_RECORD_RETENTION_YEARS = 7;

export const BOOKING_RECORDS_KEPT_FOR =
  "tax reporting and payment disputes";

/** Shown in Settings and in the privacy policy. */
export const BOOKING_RECORDS_RETENTION_COPY = `We keep invoices and booking records, including the client and payment details on those bookings, for ${BOOKING_RECORD_RETENTION_YEARS} years after the year of the booking. We keep them for ${BOOKING_RECORDS_KEPT_FOR}. After that, we delete them.`;

/** 7 years after the end of `date`'s calendar year in Malaysia. */
export function bookingRecordExpiresAt(date: Date): Date {
  const year = Number(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kuala_Lumpur",
      year: "numeric",
    }).format(date)
  );
  return new Date(Date.UTC(year + BOOKING_RECORD_RETENTION_YEARS, 11, 31, 16, 0, 0));
}
