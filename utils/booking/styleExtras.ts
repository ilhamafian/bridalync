import { resolveCatalogRole, type UserRole } from "@/schemas/roleSchema";
import { usesLooks } from "@/utils/styleTerms";

type VariantWithExtra = { event_extra_price?: number | null };

/** What picking this variant adds on top of the event price when charging by event (whole RM). */
export function getStyleExtraRm(variant: VariantWithExtra | null | undefined): number {
  const extra = variant?.event_extra_price;
  return typeof extra === "number" && Number.isFinite(extra) && extra > 0
    ? Math.round(extra)
    : 0;
}

/** Quotation row for a picked style's extra charge, e.g. "Nikah — Shawl — Bunga Raya". */
export function styleExtraLabel(sessionName: string, styleName: string): string {
  return `${sessionName} — ${styleName}`;
}

/** Whether any variant carries an extra charge (clients then get the style step). */
export function hasStyleExtras(
  styles: ReadonlyArray<{ variants: ReadonlyArray<VariantWithExtra> }>
): boolean {
  return styles.some((style) =>
    style.variants.some((variant) => getStyleExtraRm(variant) > 0)
  );
}

/**
 * Charging by event, hairstyles are still offered so the client can say what to prepare.
 * Other styles are offered only when some variant has an extra charge.
 */
export function eventStyleAlwaysOffered(
  itemRole: UserRole | null | undefined,
  accountRoles: readonly UserRole[]
): boolean {
  return resolveCatalogRole(itemRole, accountRoles) === "hairstylist";
}

/**
 * Charging by event, clients still pick a look, a hairstyle, or a style that carries an extra.
 * The pick is stored on the session; only an extra is added to the event price.
 */
export function requiresEventStyleChoice(
  serviceRole: UserRole | null | undefined,
  styles: ReadonlyArray<{ variants: ReadonlyArray<VariantWithExtra> }>
): boolean {
  if (usesLooks(serviceRole)) return true;
  if (serviceRole === "hairstylist") return styles.length > 0;
  return hasStyleExtras(styles);
}
