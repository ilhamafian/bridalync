import { LookModel } from "@/models/Look";
import { StyleModel } from "@/models/Style";
import type { DepositType } from "@/schemas/packageSchema";
import { toIdString } from "@/schemas/objectId";
import type { UserRole } from "@/schemas/roleSchema";
import { getUserRoles } from "@/schemas/roleSchema";
import type { User } from "@/schemas/userSchema";
import { accountUsesLooks, accountUsesStyles } from "@/utils/styleTerms";

/** A style or look category in one shape, so pricing and booking treat them the same. */
export type CatalogStyle = {
  _id: string;
  user_id: string;
  name: string;
  order: number;
  variants: Array<{
    name: string;
    order: number;
    price: number;
    deposit: number;
    deposit_type?: DepositType;
    event_extra_price?: number;
    duration_minutes?: number;
    /** Styles have at most one; looks up to five. */
    image_urls: string[];
  }>;
  /** Missing = the account's first role. */
  role?: UserRole;
  kind: "style" | "look";
};

type StoredVariant = {
  name: string;
  order: number;
  price: number;
  deposit: number;
  deposit_type?: DepositType;
  event_extra_price?: number;
  duration_minutes?: number;
  image_url?: string;
  image_urls?: string[];
};

function toCatalogStyle(
  doc: {
    _id: unknown;
    user_id: string;
    name: string;
    order: number;
    role?: UserRole;
    variants: StoredVariant[];
  },
  kind: CatalogStyle["kind"]
): CatalogStyle {
  return {
    _id: toIdString(doc._id as never),
    user_id: doc.user_id,
    name: doc.name,
    order: doc.order,
    ...(doc.role ? { role: doc.role } : {}),
    kind,
    variants: doc.variants.map((variant) => ({
      name: variant.name,
      order: variant.order,
      price: variant.price,
      deposit: variant.deposit,
      ...(variant.deposit_type ? { deposit_type: variant.deposit_type } : {}),
      ...(variant.event_extra_price
        ? { event_extra_price: variant.event_extra_price }
        : {}),
      ...(variant.duration_minutes != null
        ? { duration_minutes: variant.duration_minutes }
        : {}),
      image_urls:
        variant.image_urls ?? (variant.image_url ? [variant.image_url] : []),
    })),
  };
}

function accountRolesFrom(
  roleOrRoles: User["role"] | readonly UserRole[] | null | undefined
): UserRole[] {
  if (roleOrRoles && typeof roleOrRoles !== "string") {
    return getUserRoles({ roles: [...roleOrRoles] });
  }
  return getUserRoles({ role: roleOrRoles });
}

/**
 * Styles, looks, or both when the account offers makeup artist and another role.
 * A single role still loads only that collection. Sorted by `order`.
 */
export async function loadStyleCatalog(
  userId: string,
  roleOrRoles: User["role"] | readonly UserRole[] | null | undefined
): Promise<CatalogStyle[]> {
  const roles = accountRolesFrom(roleOrRoles);
  const loadStyles = roles.length === 0 || accountUsesStyles(roles);
  const loadLooks = accountUsesLooks(roles);
  const [styles, looks] = await Promise.all([
    loadStyles
      ? new StyleModel().find({ user_id: userId }, { sort: { order: 1 } })
      : Promise.resolve([]),
    loadLooks
      ? new LookModel().find({ user_id: userId }, { sort: { order: 1 } })
      : Promise.resolve([]),
  ]);
  return [
    ...styles.map((doc) => toCatalogStyle(doc, "style")),
    ...looks.map((doc) => toCatalogStyle(doc, "look")),
  ].sort((a, b) => a.order - b.order);
}

/** A style or look by id (ids are unique across both collections). */
export async function findCatalogStyle(id: string): Promise<CatalogStyle | null> {
  const style = await new StyleModel().findById(id);
  if (style) return toCatalogStyle(style, "style");
  const look = await new LookModel().findById(id);
  return look ? toCatalogStyle(look, "look") : null;
}
