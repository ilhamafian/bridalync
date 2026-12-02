import { createHash, randomBytes } from "crypto";
import { ZodSchema } from "zod";

import { ModelBase } from "@/models/ModelBase";
import {
  authHandoffSchema,
  type AuthHandoff,
  type AuthHandoffPurpose,
} from "@/schemas/authHandoffSchema";

const HANDOFF_TTL_MS: Record<AuthHandoffPurpose, number> = {
  session: 2 * 60 * 1000,
  calendar_user: 10 * 60 * 1000,
  apple_nonce: 10 * 60 * 1000,
};

function hashCode(code: string) {
  return createHash("sha256").update(code).digest("hex");
}

function isDuplicateKey(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  );
}

class AuthHandoffModel extends ModelBase<AuthHandoff> {
  protected collectionName = "auth_handoffs";
  protected schema: ZodSchema<AuthHandoff> = authHandoffSchema;
  private indexesReady: Promise<void> | null = null;

  ensureIndexes() {
    if (!this.indexesReady) {
      this.indexesReady = this.createIndexes().catch((error) => {
        this.indexesReady = null;
        throw error;
      });
    }
    return this.indexesReady;
  }

  private async createIndexes() {
    const collection = await this.getCollection();
    await collection.createIndex({ code_hash: 1 }, { unique: true });
    await collection.createIndex({ exp: 1 }, { expireAfterSeconds: 0 });
  }

  async createCode(userId: string, purpose: AuthHandoffPurpose) {
    await this.ensureIndexes();
    const code = randomBytes(32).toString("base64url");
    await this.create({
      code_hash: hashCode(code),
      user_id: userId,
      purpose,
      exp: new Date(Date.now() + HANDOFF_TTL_MS[purpose]),
    });
    return code;
  }

  /** Single use. Returns the stored user id, or null when missing or expired. */
  async consume(code: string, purpose: AuthHandoffPurpose) {
    if (!code || code.length > 200) return null;
    await this.ensureIndexes();
    const collection = await this.getCollection();
    const doc = await collection.findOneAndDelete({
      code_hash: hashCode(code),
      purpose,
      exp: { $gt: new Date() },
    } as never);
    return doc?.user_id ?? null;
  }

  /** Returns false when this nonce was already used. */
  async claimNonce(nonce: string) {
    if (!nonce || nonce.length > 200) return false;
    await this.ensureIndexes();
    try {
      await this.create({
        code_hash: hashCode(nonce),
        user_id: "apple",
        purpose: "apple_nonce",
        exp: new Date(Date.now() + HANDOFF_TTL_MS.apple_nonce),
      });
      return true;
    } catch (error) {
      if (isDuplicateKey(error)) return false;
      throw error;
    }
  }
}

export const authHandoffModel = new AuthHandoffModel();
