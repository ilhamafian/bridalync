"use client";

import { createContext, useContext, useMemo } from "react";

import type { UserRole } from "@/schemas/roleSchema";
import { getUserRoles } from "@/schemas/roleSchema";
import type { User } from "@/schemas/userSchema";
import { getStyleTerms, type StyleTerms } from "@/utils/styleTerms";

type StyleTermsContextValue = {
  terms: StyleTerms;
  roles: UserRole[];
};

const StyleTermsContext = createContext<StyleTermsContextValue>({
  terms: getStyleTerms(null),
  roles: [],
});

/** "Style" or "look" wording for the signed-in account, across the dashboard. */
export function StyleTermsProvider({
  role,
  roles,
  children,
}: {
  role: User["role"] | null;
  roles?: readonly UserRole[] | null;
  children: React.ReactNode;
}) {
  const value = useMemo(() => {
    const accountRoles = getUserRoles({ roles, role });
    const termsRole =
      accountRoles.find((item) => item !== "makeupartist") ??
      accountRoles[0] ??
      role;
    return { terms: getStyleTerms(termsRole), roles: accountRoles };
  }, [role, roles]);
  return (
    <StyleTermsContext.Provider value={value}>{children}</StyleTermsContext.Provider>
  );
}

export function useStyleTerms(): StyleTerms {
  return useContext(StyleTermsContext).terms;
}

export function useAccountRoles(): UserRole[] {
  return useContext(StyleTermsContext).roles;
}
