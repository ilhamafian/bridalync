import { AddOnModel } from "@/models/AddOn";
import { LookModel } from "@/models/Look";
import { PackageModel } from "@/models/Package";
import { StyleModel } from "@/models/Style";
import { addOnSchema } from "@/schemas/addOnSchema";
import { toIdString } from "@/schemas/objectId";
import { packageUpdateSchema } from "@/schemas/packageSchema";
import { lookUpdateSchema } from "@/schemas/lookSchema";
import type { UserRole } from "@/schemas/roleSchema";
import { styleUpdateSchema } from "@/schemas/styleSchema";

const ADD_ONS = [
  { name: "Gandik & Sanggul Lintang Setting", order: 0, price: 30 },
  { name: "Jahit Accessories Baju", order: 1, price: 30 },
] as const;

function roleSeedsAddOns(role: UserRole) {
  return (
    role === "hijabstylist" || role === "hairstylist" || role === "groomstylist"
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
 * A previous sole role keeps untagged items.
 * Events and styles start empty for new accounts so users pick from templates / upload photos.
 */
export async function syncRoleCatalog(
  userId: string,
  previous: readonly UserRole[],
  next: readonly UserRole[]
) {
  if (previous.length === 1 && previous[0]) {
    await backfillUntaggedCatalog(userId, previous[0]);
  }
  if (next.some(roleSeedsAddOns)) {
    await seedAddOnsIfEmpty(userId);
  }
}
