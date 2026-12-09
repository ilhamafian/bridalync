import {
  userRoleSchema,
  type UserRole,
} from "@/schemas/roleSchema";
import { usesLooks } from "@/utils/styleTerms";

type RoleResult =
  | { ok: true; role: UserRole }
  | { ok: false; error: string };

function parseRole(value: unknown): UserRole | undefined {
  const parsed = userRoleSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** Event role stored on save. One role is filled in; two roles must be chosen. */
export function eventRoleForSave(
  accountRoles: readonly UserRole[],
  sent: unknown,
  existing?: UserRole | null
): RoleResult | { ok: true; role: undefined } {
  if (accountRoles.length === 0) {
    return { ok: true, role: parseRole(sent) ?? existing ?? undefined };
  }
  if (accountRoles.length === 1) {
    return { ok: true, role: accountRoles[0]! };
  }
  const role = parseRole(sent) ?? existing ?? undefined;
  if (!role || !accountRoles.includes(role)) {
    return { ok: false, error: "Choose which role this event is for." };
  }
  return { ok: true, role };
}

/** Style role. Locked when the account has only one non-makeup role. */
export function styleRoleForSave(
  accountRoles: readonly UserRole[],
  sent: unknown,
  existing?: UserRole | null
): RoleResult {
  const styleRoles = accountRoles.filter((role) => !usesLooks(role));
  if (styleRoles.length === 0) {
    return { ok: false, error: "Styles aren't offered for this account." };
  }
  if (styleRoles.length === 1) {
    return { ok: true, role: styleRoles[0]! };
  }
  const role = parseRole(sent) ?? existing ?? undefined;
  if (!role || !styleRoles.includes(role)) {
    return { ok: false, error: "Choose which role this style is for." };
  }
  return { ok: true, role };
}

/** Looks always belong to the makeup artist role. */
export function lookRoleForSave(accountRoles: readonly UserRole[]): RoleResult {
  if (!accountRoles.includes("makeupartist")) {
    return { ok: false, error: "Looks are for makeup artists." };
  }
  return { ok: true, role: "makeupartist" };
}
