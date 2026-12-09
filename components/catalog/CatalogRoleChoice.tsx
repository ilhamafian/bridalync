"use client";

import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { USER_ROLE_LABELS, type UserRole } from "@/schemas/roleSchema";

/** Shown when the account offers two roles, so an event or style can belong to one. */
export function CatalogRoleChoice({
  roles,
  value,
  onChange,
  legend,
}: {
  roles: readonly UserRole[];
  value: UserRole | null;
  onChange: (role: UserRole) => void;
  legend: string;
}) {
  if (roles.length < 2) return null;

  return (
    <div className="flex flex-col gap-2">
      <Label>{legend}</Label>
      <RadioGroup
        value={value ?? ""}
        onValueChange={(next) => {
          if (roles.includes(next as UserRole)) onChange(next as UserRole);
        }}
        className="flex flex-col gap-2"
      >
        {roles.map((role) => (
          <label key={role} className="flex items-center gap-2 text-sm">
            <RadioGroupItem value={role} aria-label={USER_ROLE_LABELS[role]} />
            {USER_ROLE_LABELS[role]}
          </label>
        ))}
      </RadioGroup>
    </div>
  );
}
