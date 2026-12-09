import { MAX_LOOK_VARIANT_IMAGES } from "@/schemas/lookSchema";
import type { UserRole } from "@/schemas/roleSchema";
import type { User } from "@/schemas/userSchema";

type Role = User["role"] | null | undefined;

/** Makeup artists keep their catalog in `looks`; everyone else in `styles`. */
export function usesLooks(role: Role): boolean {
  return role === "makeupartist";
}

export function accountUsesLooks(roles: readonly UserRole[]): boolean {
  return roles.some((role) => usesLooks(role));
}

export function accountUsesStyles(roles: readonly UserRole[]): boolean {
  return roles.some((role) => !usesLooks(role));
}

/** Settings menu label. Mixed accounts offer both styles and looks. */
export function catalogSettingsLabel(roles: readonly UserRole[]): string {
  const looks = accountUsesLooks(roles);
  const styles = accountUsesStyles(roles);
  if (looks && styles) return "Events, styles & looks";
  if (looks) return "Events & looks";
  return "Events & styles";
}

export type StyleTerms = {
  kind: "style" | "look";
  /** "style" / "look" */
  one: string;
  /** "styles" / "looks" */
  many: string;
  One: string;
  Many: string;
  /** CRUD base: `/api/styles` or `/api/looks`. */
  apiPath: string;
  maxImages: number;
};

export function getStyleTerms(role: Role): StyleTerms {
  return usesLooks(role)
    ? {
        kind: "look",
        one: "look",
        many: "looks",
        One: "Look",
        Many: "Looks",
        apiPath: "/api/looks",
        maxImages: MAX_LOOK_VARIANT_IMAGES,
      }
    : {
        kind: "style",
        one: "style",
        many: "styles",
        One: "Style",
        Many: "Styles",
        apiPath: "/api/styles",
        maxImages: 1,
      };
}
