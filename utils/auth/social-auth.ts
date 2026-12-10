import type { ZodSchema } from "zod";

import { UserModel } from "@/models/User";
import { toIdString } from "@/schemas/objectId";
import {
  sessionUserSchema,
  updateUserSchema,
  userSchema,
  type SessionUser,
  type User,
} from "@/schemas/userSchema";
import { isSignupEmailAllowed } from "@/utils/auth/signup-allowlist";
import { BETA_NOT_ALLOWED_MESSAGE, SIGNUP_ENABLED } from "@/utils/auth/signup";

export class SocialAuthError extends Error {
  constructor(
    readonly code:
      | "EMAIL_UNVERIFIED"
      | "SIGNUP_DISABLED"
      | "BETA_NOT_ALLOWED"
      | "ACCOUNT_CONFLICT",
    message: string
  ) {
    super(message);
    this.name = "SocialAuthError";
  }
}

export type SocialProvider = "google" | "apple";

const PROVIDER_LABEL: Record<SocialProvider, string> = {
  google: "Google",
  apple: "Apple",
};

const ID_FIELD: Record<SocialProvider, "google_id" | "apple_id"> = {
  google: "google_id",
  apple: "apple_id",
};

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export async function authenticateSocialAccount(input: {
  provider: SocialProvider;
  subject: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
  intent: "login" | "signup";
}): Promise<SessionUser> {
  const label = PROVIDER_LABEL[input.provider];
  const idField = ID_FIELD[input.provider];
  const userModel = new UserModel();
  const email = input.email ? normalizeEmail(input.email) : "";

  if (email && !input.emailVerified) {
    throw new SocialAuthError(
      "EMAIL_UNVERIFIED",
      `${label} did not provide a verified email address.`
    );
  }

  const existingByProvider = await userModel.findOne({
    [idField]: input.subject,
  } as never);
  if (existingByProvider) {
    return sessionUserSchema.parse(existingByProvider);
  }

  if (!email) {
    throw new SocialAuthError(
      "EMAIL_UNVERIFIED",
      input.provider === "apple"
        ? "Apple did not share an email address. In Settings, open your Apple ID, then Sign in with Apple, remove Bridalync, and try again."
        : `${label} did not provide an email address.`
    );
  }

  const existingByEmail = await userModel.findOne({ email } as never);
  if (existingByEmail) {
    const linkedId = existingByEmail[idField];
    if (linkedId && linkedId !== input.subject) {
      throw new SocialAuthError(
        "ACCOUNT_CONFLICT",
        `This email is already linked to a different ${label} account.`
      );
    }

    const userId = toIdString(existingByEmail._id);
    if (!userId) {
      throw new SocialAuthError(
        "ACCOUNT_CONFLICT",
        `Could not link this ${label} account.`
      );
    }

    const name = input.name?.trim();
    await userModel.update(
      userId,
      {
        [idField]: input.subject,
        ...(existingByEmail.name || !name ? {} : { name }),
        ...(existingByEmail.profile_photo_url || !input.picture
          ? {}
          : { profile_photo_url: input.picture }),
      },
      updateUserSchema as ZodSchema<Partial<User>>
    );

    const linked = await userModel.findById(userId);
    if (!linked) {
      throw new SocialAuthError(
        "ACCOUNT_CONFLICT",
        `Could not link this ${label} account.`
      );
    }

    return sessionUserSchema.parse(linked);
  }

  if (!SIGNUP_ENABLED && input.intent === "signup") {
    throw new SocialAuthError(
      "SIGNUP_DISABLED",
      "Signup is invite-only during closed beta. Join the waitlist and we'll reach out."
    );
  }

  if (!SIGNUP_ENABLED) {
    throw new SocialAuthError(
      "SIGNUP_DISABLED",
      `No Bridalync account exists for this ${label} email. Join the waitlist and we'll reach out.`
    );
  }

  const allowed = await isSignupEmailAllowed(email);
  if (!allowed) {
    throw new SocialAuthError("BETA_NOT_ALLOWED", BETA_NOT_ALLOWED_MESSAGE);
  }

  const name = input.name?.trim();
  const created = await userModel.create(
    userSchema.parse({
      email,
      [idField]: input.subject,
      ...(name ? { name } : {}),
      ...(input.picture ? { profile_photo_url: input.picture } : {}),
      scheduling: "dynamic",
    })
  );

  return sessionUserSchema.parse(created);
}
