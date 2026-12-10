import type { Filter, WithId } from "mongodb";
import { ObjectId } from "mongodb";
import { ZodSchema } from "zod";

import { ModelBase } from "@/models/ModelBase";
import { toIdString } from "@/schemas/objectId";
import {
  timeBlockSchema,
  type TimeBlock,
} from "@/schemas/timeBlockSchema";

class TimeBlockModel extends ModelBase<TimeBlock> {
  protected collectionName = "time_blocks";
  protected schema: ZodSchema<TimeBlock> = timeBlockSchema;

  async ensureIndexes() {
    const collection = await this.getCollection();
    await collection.createIndex(
      { user_id: 1, start: 1 },
      { name: "time_blocks_user_start" }
    );
  }

  async findByUserId(user_id: string): Promise<WithId<TimeBlock>[]> {
    return this.find({ user_id } as Filter<TimeBlock>, { sort: { start: 1 } });
  }

  async deleteForUser(user_id: string, id: string) {
    const collection = await this.getCollection();
    const objectId = ObjectId.isValid(id) ? new ObjectId(id) : id;
    await collection.deleteOne({
      _id: objectId,
      user_id,
    } as Filter<TimeBlock>);
  }
}

export const timeBlockModel = new TimeBlockModel();

export function serializeTimeBlock(doc: WithId<TimeBlock>) {
  return {
    _id: toIdString(doc._id),
    title: doc.title,
    type: doc.type,
    start: new Date(doc.start).toISOString(),
    end: new Date(doc.end).toISOString(),
    ...(doc.location ? { location: doc.location } : {}),
    ...(doc.recurrence ? { recurrence: doc.recurrence } : {}),
  };
}
