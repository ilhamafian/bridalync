"use client"

import { WizardGlass, wizardCardClassName } from "@/components/booking/wizardGlass"
import { CardContent } from "@/components/ui/card"
import { useLocale } from "@/components/LocaleProvider"
import { LocationMapPicker, MapsProvider } from "@/components/LocationMapPicker"
import { formatLocationAddress } from "@/utils/session"
import type { Address } from "@/schemas/addressSchema"
import type { PackageWalkInMode } from "@/schemas/packageSchema"

type SessionLocationPickerProps = {
  /** Stylist's saved place. Walk-in is offered only when this is set. */
  baseAddress: Address | null
  walkInMode?: PackageWalkInMode
  walkIn: boolean
  onWalkInChange: (value: boolean) => void
  location: Address | null
  onLocationChange: (location: Address) => void
  helperText?: string
  showSameLocationToggle?: boolean
  sameLocationForAll?: boolean
  onSameLocationForAllChange?: (value: boolean) => void
  /** Skip the glass card so this can sit inside the date step. */
  embedded?: boolean
}

function WalkInChoice({
  checked,
  onChange,
  address,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  address: Address
}) {
  const { t } = useLocale()
  return (
    <div className="flex flex-col gap-2">
      <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          className="size-4 rounded border-border accent-rose-800"
        />
        {t.comeToYou}
      </label>
      {checked ? (
        <div className="flex flex-col gap-1">
          <p className="text-sm text-foreground">
            {formatLocationAddress(address)}
          </p>
          <p className="text-xs text-muted-foreground">{t.comeToYouHint}</p>
        </div>
      ) : null}
    </div>
  )
}

export function SessionLocationPicker({
  baseAddress,
  walkInMode = "default",
  walkIn,
  onWalkInChange,
  location,
  onLocationChange,
  helperText,
  showSameLocationToggle = false,
  sameLocationForAll = true,
  onSameLocationForAllChange,
  embedded = false,
}: SessionLocationPickerProps) {
  const { t } = useLocale()
  const canChooseWalkIn = Boolean(baseAddress) && walkInMode === "default"

  const fields = (
    <div className="flex w-full flex-col gap-4">
      {walkInMode === "only" && baseAddress ? (
        <>
          <p className="text-sm font-medium text-foreground">
            {t.walkInOnlyNotice}
          </p>
          <p className="text-sm text-foreground">
            {formatLocationAddress(baseAddress)}
          </p>
          <p className="text-xs text-muted-foreground">{t.comeToYouHint}</p>
        </>
      ) : (
        <>
          <p className="text-left text-sm text-zinc-600 dark:text-zinc-400">
            {t.locationNotDecided}
          </p>
          {showSameLocationToggle && onSameLocationForAllChange ? (
            <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={sameLocationForAll}
                onChange={(event) =>
                  onSameLocationForAllChange(event.target.checked)
                }
                className="size-4 rounded border-border accent-rose-800"
              />
              {t.sameLocationAll}
            </label>
          ) : null}
          {canChooseWalkIn && baseAddress ? (
            <WalkInChoice
              checked={walkIn}
              onChange={onWalkInChange}
              address={baseAddress}
            />
          ) : null}
          {walkIn ? null : (
            <LocationMapPicker
              value={location}
              onChange={onLocationChange}
              hint={t.mapHint}
              pinnedLabel={t.pinnedOnMap}
              selectedLabel={t.selectedLocation}
            />
          )}
          {!walkIn && helperText ? (
            <p className="text-xs text-muted-foreground">{helperText}</p>
          ) : null}
        </>
      )}
    </div>
  )

  const body = <MapsProvider>{fields}</MapsProvider>

  if (embedded) return body

  return (
    <WizardGlass className={wizardCardClassName}>
      <CardContent className="flex flex-col gap-4">{body}</CardContent>
    </WizardGlass>
  )
}
