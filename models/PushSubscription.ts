import { ObjectId, type WithId } from "mongodb";
import { ZodSchema } from "zod";

import { ModelBase } from "@/models/ModelBase";
import {
  pushSubscriptionSchema,
  type PushSubscriptionInput,
  type PushSubscriptionRecord,
} from "@/schemas/pushSubscriptionSchema";
import { iosPushEndpoint } from "@/utils/push/iosEndpoint";

class PushSubscriptionModel extends ModelBase<PushSubscriptionRecord> {
  protected collectionName = "push_subscriptions";
  protected schema: ZodSchema<PushSubscriptionRecord> = pushSubscriptionSchema;

  async upsertForUser(
    userId: string,
    input: PushSubscriptionInput,
    userAgent?: string
  ): Promise<WithId<PushSubscriptionRecord>> {
    if (input.platform === "ios") {
      return this.upsertIos(userId, input, userAgent);
    }
    return this.upsertWeb(userId, input, userAgent);
  }

  private async upsertWeb(
    userId: string,
    input: Extract<PushSubscriptionInput, { platform?: "web" }>,
    userAgent?: string
  ): Promise<WithId<PushSubscriptionRecord>> {
    const collection = await this.getCollection();
    const now = new Date();
    const doc: PushSubscriptionRecord = {
      userId,
      platform: "web",
      endpoint: input.endpoint,
      keys: input.keys,
      expirationTime: input.expirationTime ?? null,
      ...(userAgent ? { userAgent } : {}),
      updated_at: now,
    };

    await collection.updateOne(
      { endpoint: input.endpoint },
      {
        $set: doc,
        $setOnInsert: {
          _id: new ObjectId(),
          created_at: now,
        },
      },
      { upsert: true }
    );

    return this.requireSaved(input.endpoint);
  }

  private async upsertIos(
    userId: string,
    input: Extract<PushSubscriptionInput, { platform: "ios" }>,
    userAgent?: string
  ): Promise<WithId<PushSubscriptionRecord>> {
    const collection = await this.getCollection();
    const now = new Date();
    const endpoint = iosPushEndpoint(input.environment, input.token);
    const doc: PushSubscriptionRecord = {
      userId,
      platform: "ios",
      endpoint,
      token: input.token.trim().toLowerCase(),
      apnsEnvironment: input.environment,
      ...(userAgent ? { userAgent } : {}),
      updated_at: now,
    };

    await collection.updateOne(
      { endpoint },
      {
        $set: doc,
        $unset: { keys: "", expirationTime: "" },
        $setOnInsert: {
          _id: new ObjectId(),
          created_at: now,
        },
      },
      { upsert: true }
    );

    return this.requireSaved(endpoint);
  }

  private async requireSaved(endpoint: string): Promise<WithId<PushSubscriptionRecord>> {
    const collection = await this.getCollection();
    const saved = await collection.findOne({ endpoint } as never);
    if (!saved) {
      throw new Error("Failed to save push subscription");
    }
    return saved as WithId<PushSubscriptionRecord>;
  }

  async findByUserId(userId: string): Promise<WithId<PushSubscriptionRecord>[]> {
    return this.find({ userId } as never);
  }

  async deleteByEndpoint(userId: string, endpoint: string): Promise<void> {
    const collection = await this.getCollection();
    await collection.deleteOne({ userId, endpoint } as never);
  }

  async deleteByEndpointOnly(endpoint: string): Promise<void> {
    const collection = await this.getCollection();
    await collection.deleteOne({ endpoint } as never);
  }
}

export const pushSubscriptionModel = new PushSubscriptionModel();
