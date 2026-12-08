"use client";

import { format } from "date-fns";

import { PdfDownloadButton } from "@/components/dashboard/PdfDownloadButton";
import { parseMonthKey } from "@/utils/payments";

export function StatementDownloadButton({ monthKey }: { monthKey: string }) {
  const monthStart = parseMonthKey(monthKey);
  const period = monthStart ? format(monthStart, "MMMM yyyy") : "this month";

  return (
    <PdfDownloadButton
      href={`/api/payments/statement?month=${encodeURIComponent(monthKey)}`}
      fallbackFilename={`statement-${monthKey}.pdf`}
      idleLabel={`Download ${period} statement`}
      errorFallback="Couldn't download the statement."
      readyHint="Statement ready, tap to save"
    />
  );
}
