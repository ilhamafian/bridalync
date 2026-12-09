import { LookModel } from "@/models/Look";
import { StyleModel } from "@/models/Style";
import { toIdString } from "@/schemas/objectId";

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
