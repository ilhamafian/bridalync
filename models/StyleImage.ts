import { ZodSchema } from "zod";

import { ModelBase } from "@/models/ModelBase";
import { styleImageSchema, type StyleImage } from "@/schemas/styleImageSchema";

export class StyleImageModel extends ModelBase<StyleImage> {
  protected collectionName = "style_images";
  protected schema: ZodSchema<StyleImage> = styleImageSchema;

  async getByUserId(user_id: string) {
    return this.find({ user_id }, { sort: { created_at: -1, _id: -1 } });
  }
}
