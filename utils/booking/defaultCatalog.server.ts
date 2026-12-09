import { AddOnModel } from "@/models/AddOn";
import { LookModel } from "@/models/Look";
import { PackageModel } from "@/models/Package";
import { StyleModel } from "@/models/Style";
import { addOnSchema } from "@/schemas/addOnSchema";
import { toIdString } from "@/schemas/objectId";
import { packageSchema, packageUpdateSchema } from "@/schemas/packageSchema";
import { lookUpdateSchema } from "@/schemas/lookSchema";
import type { UserRole } from "@/schemas/roleSchema";
import { styleSchema, styleUpdateSchema } from "@/schemas/styleSchema";

const MUA_PACKAGES = [
  { name: "Nikah", price: 800, deposit: 250, order: 0 },
  { name: "Sanding", price: 800, deposit: 250, order: 1 },
  { name: "Tunang", price: 450, deposit: 150, order: 2 },
  { name: "Konvo", price: 450, deposit: 150, order: 3 },
  { name: "Photoshoot", price: 450, deposit: 150, order: 4 },
  { name: "Trial Makeup", price: 600, deposit: 200, order: 5 },
] as const;

const BRIDE_ASSISTANT_PACKAGES = MUA_PACKAGES.filter(
  (pkg) => pkg.name !== "Trial Makeup"
);

const HS_PACKAGES = [
  { name: "Nikah", order: 0 },
  { name: "Sanding", order: 1 },
  { name: "Tunang", order: 2 },
  { name: "Event", order: 3 },
  { name: "Trial Hijab", order: 4 },
] as const;

const HAIR_PACKAGES = [
  { name: "Nikah", order: 0 },
  { name: "Sanding", order: 1 },
  { name: "Tunang", order: 2 },
  { name: "Event", order: 3 },
  { name: "Trial Hair", order: 4 },
] as const;

const GROOM_PACKAGES = [
  { name: "Nikah", order: 0 },
  { name: "Sanding", order: 1 },
  { name: "Tunang", order: 2 },
  { name: "Event", order: 3 },
  { name: "Trial Groom", order: 4 },
] as const;

const STYLES = [
  {
    name: "SHAWL",
    order: 0,
    variants: [
      { name: "Neat & Clean Shawl", order: 0, price: 200, deposit: 50 },
      { name: "Flowy Shawl (No Draping)", order: 1, price: 200, deposit: 50 },
      { name: "Flowy Shawl (Chest Covered)", order: 2, price: 230, deposit: 50 },
      { name: "Baby Turkish", order: 3, price: 230, deposit: 50 },
    ],
  },
  {
    name: "BAWAL",
    order: 1,
    variants: [
      { name: "Neat Bawal", order: 0, price: 200, deposit: 50 },
      { name: "Bawal Drape", order: 1, price: 230, deposit: 50 },
    ],
  },
  {
    name: "Turkish",
    order: 2,
    variants: [{ name: "Turkish Net", order: 0, price: 400, deposit: 100 }],
  },
] as const;

const HAIR_STYLES = [
  {
    name: "Hair Up",
    order: 0,
    variants: [{ name: "Hair Up", order: 0, price: 200, deposit: 50 }],
  },
  {
    name: "Hair Down",
    order: 1,
    variants: [{ name: "Hair Down", order: 0, price: 200, deposit: 50 }],
  },
  {
    name: "Pageant",
    order: 2,
    variants: [{ name: "Pageant", order: 0, price: 200, deposit: 50 }],
  },
] as const;

const ADD_ONS = [
  { name: "Gandik & Sanggul Lintang Setting", order: 0, price: 30 },
  { name: "Jahit Accessories Baju", order: 1, price: 30 },
] as const;

function defaultPackagesForRole(role: UserRole) {
  switch (role) {
    case "brideassistant":
      return BRIDE_ASSISTANT_PACKAGES;
    case "hairstylist":
      return HAIR_PACKAGES;
    case "groomstylist":
      return GROOM_PACKAGES;
    case "hijabstylist":
      return HS_PACKAGES;
    default:
      return MUA_PACKAGES;
  }
}

function nextOrder(orders: number[]) {
  return orders.reduce((max, order) => Math.max(max, order), -1) + 1;
}

function roleSeedsStyles(role: UserRole) {
  return role === "hijabstylist" || role === "hairstylist";
}

function roleSeedsAddOns(role: UserRole) {
  return (
    role === "hijabstylist" || role === "hairstylist" || role === "groomstylist"
  );
}

/** Default events (and styles, for hijab and hair) for a role that has none yet. */
export async function seedRoleIfEmpty(userId: string, role: UserRole) {
  const packageModel = new PackageModel();
  const packages = await packageModel.find({ user_id: userId });
  if (packages.some((pkg) => pkg.role === role)) return;

  const packageStart = nextOrder(packages.map((pkg) => pkg.order));
  await Promise.all(
    defaultPackagesForRole(role).map((pkg, index) =>
      packageModel.create(
        packageSchema.parse({
          user_id: userId,
          ...pkg,
          role,
          order: packageStart + index,
        })
      )
    )
  );

  if (!roleSeedsStyles(role)) return;

  const styleModel = new StyleModel();
  const styles = await styleModel.find({ user_id: userId });
  if (styles.some((style) => style.role === role)) return;
  const templates = role === "hairstylist" ? HAIR_STYLES : STYLES;
  const styleStart = nextOrder(styles.map((style) => style.order));
  await Promise.all(
    templates.map((style, index) =>
      styleModel.create(
        styleSchema.parse({
          user_id: userId,
          ...style,
          role,
          order: styleStart + index,
        })
      )
    )
  );
}

async function seedAddOnsIfEmpty(userId: string) {
  const addOnModel = new AddOnModel();
  const existing = await addOnModel.findOne({ user_id: userId } as never);
  if (existing) return;
  await Promise.all(
    ADD_ONS.map((addOn) =>
      addOnModel.create(
        addOnSchema.parse({
          user_id: userId,
          ...addOn,
        })
      )
    )
  );
}

/** Tag events, styles, and looks that predate per-role catalogs. */
export async function backfillUntaggedCatalog(userId: string, role: UserRole) {
  const packageModel = new PackageModel();
  const styleModel = new StyleModel();
  const lookModel = new LookModel();
  const [packages, styles, looks] = await Promise.all([
    packageModel.find({ user_id: userId }),
    styleModel.find({ user_id: userId }),
    lookModel.find({ user_id: userId }),
  ]);

  await Promise.all([
    ...packages
      .filter((pkg) => !pkg.role)
      .map((pkg) =>
        packageModel.update(toIdString(pkg._id), { role }, packageUpdateSchema)
      ),
    ...styles
      .filter((style) => !style.role)
      .map((style) =>
        styleModel.update(toIdString(style._id), { role }, styleUpdateSchema)
      ),
    ...looks
      .filter((look) => !look.role)
      .map((look) =>
        lookModel.update(toIdString(look._id), { role }, lookUpdateSchema)
      ),
  ]);
}

/**
 * Keep catalogs aligned with the saved roles.
 * A previous sole role keeps untagged items. Each current role with no events is seeded.
 * Removing a role leaves its items saved.
 */
export async function syncRoleCatalog(
  userId: string,
  previous: readonly UserRole[],
  next: readonly UserRole[]
) {
  if (previous.length === 1 && previous[0]) {
    await backfillUntaggedCatalog(userId, previous[0]);
  }
  for (const role of next) {
    await seedRoleIfEmpty(userId, role);
  }
  if (next.some(roleSeedsAddOns)) {
    await seedAddOnsIfEmpty(userId);
  }
}
