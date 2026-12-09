import { z } from "zod";

export const USER_ROLES = ["hijabstylist", "groomstylist", "hairstylist", "makeupartist", "brideassistant"] as const;
export const userRoleSchema = z.enum(USER_ROLES);
export type UserRole = z.infer<typeof userRoleSchema>;

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  makeupartist: "Makeup Artist",
  groomstylist: "Groom Stylist",
  hijabstylist: "Hijab Stylist",
  hairstylist: "Hairstylist",
  brideassistant: "Bride Assistant",
};

/** Default pricing model for a new account: every role charges by event. */
export function getDefaultChargeBy(_role: UserRole): "package" | "style" {
  return "package";
}

/** One or two roles on an account. Order is the order they were chosen. */
export const userRolesSchema = z
  .array(userRoleSchema)
  .min(1)
  .max(2)
  .refine((roles) => new Set(roles).size === roles.length, {
    message: "Pick each role once.",
  });

export type UserRoles = z.infer<typeof userRolesSchema>;

/** `roles` when set, otherwise the legacy single `role`. */
export function getUserRoles(
  user:
    | { roles?: readonly UserRole[] | null; role?: UserRole | null }
    | null
    | undefined
): UserRole[] {
  if (!user) return [];
  const listed = (user.roles ?? []).filter(
    (role): role is UserRole => userRoleSchema.safeParse(role).success
  );
  if (listed.length > 0) return [...new Set(listed)].slice(0, 2);
  return user.role ? [user.role] : [];
}

/** "Hijab Stylist & Hairstylist". */
export function formatRoleList(
  roles: readonly UserRole[],
  labels: Record<UserRole, string> = USER_ROLE_LABELS
): string {
  return roles.map((role) => labels[role]).join(" & ");
}

/**
 * Role an event, style, or look belongs to.
 * Missing means the account's first role, so catalogs saved before roles were tagged still load.
 */
export function resolveCatalogRole(
  itemRole: UserRole | null | undefined,
  accountRoles: readonly UserRole[]
): UserRole | undefined {
  if (itemRole) return itemRole;
  return accountRoles[0];
}

/** Clients only see items for a role the account still offers. */
export function isCatalogRoleOffered(
  itemRole: UserRole | null | undefined,
  accountRoles: readonly UserRole[]
): boolean {
  const resolved = resolveCatalogRole(itemRole, accountRoles);
  return resolved != null && accountRoles.includes(resolved);
}

export function matchesServiceRole(
  itemRole: UserRole | null | undefined,
  service: UserRole,
  accountRoles: readonly UserRole[]
): boolean {
  return resolveCatalogRole(itemRole, accountRoles) === service;
}

/** True when the selected roles don't share a default charge-by. */
export function chargeByDefaultsDisagree(roles: readonly UserRole[]): boolean {
  if (roles.length < 2) return false;
  return getDefaultChargeBy(roles[0]!) !== getDefaultChargeBy(roles[1]!);
}

/** Shared default when every selected role agrees. Otherwise null, so the form asks. */
export function sharedDefaultChargeBy(
  roles: readonly UserRole[]
): "package" | "style" | null {
  if (roles.length === 0) return null;
  const first = getDefaultChargeBy(roles[0]!);
  return roles.every((role) => getDefaultChargeBy(role) === first) ? first : null;
}
