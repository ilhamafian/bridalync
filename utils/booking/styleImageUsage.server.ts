import { LookModel } from "@/models/Look";
import { StyleModel } from "@/models/Style";
import { lookUpdateSchema } from "@/schemas/lookSchema";
import { toIdString } from "@/schemas/objectId";
import { styleUpdateSchema } from "@/schemas/styleSchema";

/**
 * Ensures every image URL is used at most once across all of a freelancer's
 * styles and looks (and across variants within the same style/look).
 */
export async function findDuplicateStyleImageError(
  userId: string,
  incomingUrls: string[],
  excludeId?: string
): Promise<string | null> {
  const cleaned = incomingUrls
    .map((url) => url.trim())
    .filter((url) => url.length > 0);
  if (cleaned.length === 0) return null;

  const seen = new Set<string>();
  for (const url of cleaned) {
    if (seen.has(url)) {
      return "Each image can only be used once.";
    }
    seen.add(url);
  }

  const [styles, looks] = await Promise.all([
    new StyleModel().find({ user_id: userId }),
    new LookModel().find({ user_id: userId }),
  ]);

  const used = new Set<string>();
  for (const style of styles) {
    if (excludeId && toIdString(style._id) === excludeId) continue;
    for (const variant of style.variants) {
      if (variant.image_url) used.add(variant.image_url);
    }
  }
  for (const look of looks) {
    if (excludeId && toIdString(look._id) === excludeId) continue;
    for (const variant of look.variants) {
      for (const url of variant.image_urls ?? []) {
        if (url) used.add(url);
      }
    }
  }

  for (const url of cleaned) {
    if (used.has(url)) {
      return "An image is already used by another style. Each image can only be used once.";
    }
  }

  return null;
}

/** Point every style and look that uses `fromUrl` at `toUrl`. */
export async function replaceStyleImageUrl(
  userId: string,
  fromUrl: string,
  toUrl: string
) {
  if (fromUrl === toUrl) return;

  const styleModel = new StyleModel();
  const lookModel = new LookModel();
  const [styles, looks] = await Promise.all([
    styleModel.find({ user_id: userId }),
    lookModel.find({ user_id: userId }),
  ]);

  await Promise.all([
    ...styles.map(async (style) => {
      const id = toIdString(style._id);
      if (!id) return;
      let changed = false;
      const variants = style.variants.map((variant) => {
        if (variant.image_url !== fromUrl) return variant;
        changed = true;
        return { ...variant, image_url: toUrl };
      });
      if (!changed) return;
      await styleModel.update(id, { variants }, styleUpdateSchema);
    }),
    ...looks.map(async (look) => {
      const id = toIdString(look._id);
      if (!id) return;
      let changed = false;
      const variants = look.variants.map((variant) => {
        const urls = variant.image_urls ?? [];
        if (!urls.includes(fromUrl)) return variant;
        changed = true;
        return {
          ...variant,
          image_urls: urls.map((url) => (url === fromUrl ? toUrl : url)),
        };
      });
      if (!changed) return;
      await lookModel.update(id, { variants }, lookUpdateSchema);
    }),
  ]);
}
