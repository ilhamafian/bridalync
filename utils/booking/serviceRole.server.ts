import { PackageModel } from "@/models/Package";
import { OTHERS_EVENT_ID } from "@/schemas/bookingSchema";
import {
  matchesServiceRole,
  type UserRole,
} from "@/schemas/roleSchema";
import { findCatalogStyle } from "@/utils/booking/styleCatalog.server";

function catalogStyleId(styleId: string | undefined) {
  if (!styleId) return null;
  const index = styleId.lastIndexOf(":");
  return index === -1 ? styleId : styleId.slice(0, index);
}

/**
 * Two-role accounts must name the service, and the event and style must belong to it.
 * Returns an error message, or null when the booking is allowed.
 */
export async function bookingServiceError(input: {
  accountRoles: readonly UserRole[];
  serviceRole?: UserRole | null;
  packageId?: string | null;
  styleIds?: Array<string | undefined>;
  customEvent?: boolean;
}): Promise<string | null> {
  if (input.accountRoles.length < 2) return null;
  const service = input.serviceRole;
  if (!service || !input.accountRoles.includes(service)) {
    return "Choose which service this booking is for.";
  }

  const packageId =
    input.customEvent || !input.packageId || input.packageId === OTHERS_EVENT_ID
      ? null
      : input.packageId;
  if (packageId) {
    const pkg = await new PackageModel().findById(packageId);
    if (
      !pkg ||
      !matchesServiceRole(pkg.role, service, input.accountRoles)
    ) {
      return "That event isn't offered for this service.";
    }
  }

  for (const styleId of input.styleIds ?? []) {
    const id = catalogStyleId(styleId);
    if (!id) continue;
    const style = await findCatalogStyle(id);
    if (!style) continue;
    const allowed =
      (style.kind === "look" && service === "makeupartist") ||
      matchesServiceRole(style.role, service, input.accountRoles);
    if (!allowed) {
      return "That style isn't offered for this service.";
    }
  }

  return null;
}
