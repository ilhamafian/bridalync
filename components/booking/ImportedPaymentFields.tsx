"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";
import { toDateKey } from "@/utils/booking/availability";
import { formatRm } from "@/utils/booking/pricing";
import {
  parseImportedRm,
  type ImportedPaymentForm,
  type ImportedPaymentStatus,
} from "@/utils/booking/importedPayment";

const inputClassName = cn(
  "h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground",
  "placeholder:text-muted-foreground",
  "outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
);

const STATUS_OPTIONS: { value: ImportedPaymentStatus; label: string }[] = [
  { value: "unpaid", label: "Unpaid" },
  { value: "deposit", label: "Deposit paid" },
  { value: "full", label: "Paid in full" },
];

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

/** Payment the stylist received outside Bridalync, for an imported booking. */
export function ImportedPaymentFields({
  value,
  onChange,
}: {
  value: ImportedPaymentForm;
  onChange: (patch: Partial<ImportedPaymentForm>) => void;
}) {
  const today = toDateKey(new Date());
  const total = parseImportedRm(value.totalRm);
  const paid = parseImportedRm(value.paidRm);
  const balance =
    value.status === "deposit" && total != null && paid != null
      ? total - paid
      : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <Label>Payment</Label>
        <p className="text-xs text-muted-foreground">
          Record what the client already paid. A deposit or full payment, with
          its date, shows on Payments and on the invoice. An unpaid total shows
          under Outstanding payments when the session is this month.
        </p>
      </div>

      <RadioGroup
        value={value.status}
        onValueChange={(next) =>
          onChange({ status: next as ImportedPaymentStatus })
        }
        className="gap-2"
      >
        {STATUS_OPTIONS.map((option) => (
          <label
            key={option.value}
            htmlFor={`imported-payment-${option.value}`}
            className="flex cursor-pointer items-center gap-3 rounded-md border border-border px-3 py-2 text-sm"
          >
            <RadioGroupItem
              value={option.value}
              id={`imported-payment-${option.value}`}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </RadioGroup>

      <Field
        label={
          value.status === "full"
            ? "Amount (RM)"
            : value.status === "unpaid"
              ? "Amount due (RM)"
              : "Total (RM)"
        }
      >
        <Input
          className={inputClassName}
          type="number"
          inputMode="decimal"
          min={0}
          step={1}
          value={value.totalRm}
          placeholder={value.status === "unpaid" ? "Optional" : "500"}
          onChange={(event) => onChange({ totalRm: event.target.value })}
        />
      </Field>

      {value.status === "deposit" ? (
        <Field label="Amount paid (RM)">
          <Input
            className={inputClassName}
            type="number"
            inputMode="decimal"
            min={0}
            step={1}
            value={value.paidRm}
            placeholder="200"
            onChange={(event) => onChange({ paidRm: event.target.value })}
          />
        </Field>
      ) : null}

      {value.status !== "unpaid" ? (
        <Field label="Payment date">
          <Input
            className={inputClassName}
            type="date"
            max={today}
            value={value.paidAt}
            onChange={(event) => onChange({ paidAt: event.target.value })}
          />
        </Field>
      ) : null}

      {value.status === "deposit" ? (
        <div className="flex flex-col gap-3">
          {balance != null && balance <= 0 ? (
            <p className="text-xs text-destructive">
              That amount pays the booking in full. Choose Paid in full.
            </p>
          ) : null}
          {balance != null && balance > 0 && !value.balancePaid ? (
            <p className="text-xs text-muted-foreground">
              Balance remaining {formatRm(balance)}
            </p>
          ) : null}
          <div className="flex items-start gap-3">
            <Checkbox
              id="imported-balance-paid"
              checked={value.balancePaid}
              onCheckedChange={(checked) =>
                onChange({ balancePaid: checked === true })
              }
            />
            <label
              htmlFor="imported-balance-paid"
              className="flex cursor-pointer flex-col gap-0.5"
            >
              <span className="text-sm font-medium">Balance has been paid</span>
              <span className="text-xs text-muted-foreground">
                {balance != null && balance > 0
                  ? `${formatRm(balance)} received on the date below.`
                  : "The rest of the total, on its own date."}
              </span>
            </label>
          </div>
          {value.balancePaid ? (
            <Field label="Balance payment date">
              <Input
                className={inputClassName}
                type="date"
                max={today}
                value={value.balancePaidAt}
                onChange={(event) =>
                  onChange({ balancePaidAt: event.target.value })
                }
              />
            </Field>
          ) : null}
        </div>
      ) : null}

      {value.status === "unpaid" ? (
        <p className="text-xs text-muted-foreground">
          Leave the amount blank to keep this booking off Payments. Clear a
          saved amount to remove it.
        </p>
      ) : null}
    </div>
  );
}
