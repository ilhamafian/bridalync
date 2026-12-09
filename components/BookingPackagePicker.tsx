"use client"

import { WizardChoice } from "@/components/booking/wizardGlass"
import { useLocale } from "@/components/LocaleProvider"
import { cn } from "@/lib/utils"
import type { PackageDayMode } from "@/schemas/packageSchema"

export type PackageOption = {
  id: string
  name: string
  description?: string
  dayMode?: PackageDayMode
}

type BookingPackagePickerProps = {
  packages: PackageOption[]
  selectedPackageId: string | null
  onPackageChange: (packageId: string) => void
}

export function BookingPackagePicker({
  packages,
  selectedPackageId,
  onPackageChange,
}: BookingPackagePickerProps) {
  const { t } = useLocale()

  if (packages.length === 0) {
    return (
      <p className="mx-auto w-full max-w-xs px-4 text-center text-sm text-muted-foreground">
        {t.noPackagesAvailable}
      </p>
    )
  }

  return (
    <div className="flex w-full flex-col gap-2" role="radiogroup">
      {packages.map((pkg) => {
        const isSelected = selectedPackageId === pkg.id
        const dayBadge =
          pkg.dayMode === "same_day"
            ? t.sameDayBadge
            : pkg.dayMode === "different_day"
              ? t.differentDayBadge
              : null

        return (
          <WizardChoice
            key={pkg.id}
            selected={isSelected}
            role="radio"
            aria-checked={isSelected}
            className="relative h-auto min-h-10 w-full justify-between px-4 py-3 text-left whitespace-normal"
            onClick={() => onPackageChange(pkg.id)}
          >
            <span className="flex min-w-0 flex-1 items-start gap-2.5">
              <span
                className={cn(
                  "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border",
                  isSelected
                    ? "border-white bg-white"
                    : "border-border bg-background/80"
                )}
              >
                {isSelected ? (
                  <span className="size-2.5 rounded-full bg-rose-800" />
                ) : null}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-start justify-between gap-2">
                  <span className="block font-medium">{pkg.name}</span>
                  {dayBadge ? (
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium leading-tight",
                        isSelected
                          ? "bg-white/20 text-white"
                          : "bg-rose-800/10 text-rose-900 dark:bg-rose-400/15 dark:text-rose-300"
                      )}
                    >
                      {dayBadge}
                    </span>
                  ) : null}
                </span>
                {pkg.description ? (
                  <span
                    className={cn(
                      "block whitespace-pre-line text-xs font-normal",
                      isSelected ? "text-white/80" : "text-muted-foreground"
                    )}
                  >
                    {pkg.description}
                  </span>
                ) : null}
              </span>
            </span>
          </WizardChoice>
        )
      })}
    </div>
  )
}
