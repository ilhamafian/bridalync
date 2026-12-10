import type { Filter, WithId } from "mongodb";
import { ZodSchema, z } from "zod";

import { ModelBase } from "@/models/ModelBase";

const routeCacheSchema = z.object({
  key: z.string().min(1),
  durationSeconds: z.number().nonnegative(),
  distanceMeters: z.number().nonnegative(),
  expireAt: z.coerce.date(),
});

export type RouteCacheEntry = z.infer<typeof routeCacheSchema>;

class RouteCacheModel extends ModelBase<RouteCacheEntry> {
  protected collectionName = "route_cache";
  protected schema: ZodSchema<RouteCacheEntry> = routeCacheSchema;

  async ensureIndexes() {
    const collection = await this.getCollection();
    await collection.createIndex({ key: 1 }, { unique: true, name: "route_cache_key" });
    await collection.createIndex(
      { expireAt: 1 },
      { expireAfterSeconds: 0, name: "route_cache_ttl" }
    );
  }

  async findFresh(key: string): Promise<WithId<RouteCacheEntry> | null> {
    const query: Filter<RouteCacheEntry> = {
      key,
      expireAt: { $gt: new Date() },
    };
    return this.findOne(query);
  }

  async save(entry: RouteCacheEntry) {
    const collection = await this.getCollection();
    const validated = routeCacheSchema.parse(entry);
    await collection.updateOne(
      { key: validated.key } as Filter<RouteCacheEntry>,
      { $set: validated },
      { upsert: true }
    );
  }
}

export const routeCacheModel = new RouteCacheModel();
