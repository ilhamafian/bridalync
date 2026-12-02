import { createHash, createPublicKey, timingSafeEqual, verify } from "crypto";

import { IOS_BUNDLE_ID } from "@/utils/auth/ios-app";

const APPLE_ISSUER = "https://appleid.apple.com";
const APPLE_KEYS_URL = "https://appleid.apple.com/auth/keys";

type AppleJwk = JsonWebKey & { kid?: string; alg?: string };

type AppleIdentityClaims = {
  iss?: string;
  aud?: string | string[];
  exp?: number;
  iat?: number;
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  nonce?: string;
};

export class AppleTokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AppleTokenError";
  }
}

export type VerifiedAppleIdentity = {
  sub: string;
  email?: string;
  emailVerified: boolean;
};

let cachedKeys: { exp: number; keys: AppleJwk[] } | null = null;

function decodeJson<T>(segment: string): T | null {
  try {
    return JSON.parse(Buffer.from(segment, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

async function fetchAppleKeys() {
  if (cachedKeys && cachedKeys.exp > Date.now()) return cachedKeys.keys;

  const response = await fetch(APPLE_KEYS_URL, { cache: "no-store" });
  if (!response.ok) {
    throw new AppleTokenError("Could not load Apple signing keys.");
  }

  const body = (await response.json()) as { keys?: AppleJwk[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  cachedKeys = { exp: Date.now() + 60 * 60 * 1000, keys };
  return keys;
}

async function appleKeyFor(kid: string) {
  let keys = await fetchAppleKeys();
  let match = keys.find((key) => key.kid === kid);
  if (!match) {
    cachedKeys = null;
    keys = await fetchAppleKeys();
    match = keys.find((key) => key.kid === kid);
  }
  return match ?? null;
}

function emailIsVerified(value: AppleIdentityClaims["email_verified"]) {
  return value === true || value === "true";
}

export async function verifyAppleIdentityToken(
  identityToken: string,
  nonce: string
): Promise<VerifiedAppleIdentity> {
  const parts = identityToken.split(".");
  if (parts.length !== 3) {
    throw new AppleTokenError("Apple identity token is malformed.");
  }

  const header = decodeJson<{ alg?: string; kid?: string }>(parts[0]);
  const claims = decodeJson<AppleIdentityClaims>(parts[1]);
  if (!header || !claims || header.alg !== "RS256" || !header.kid) {
    throw new AppleTokenError("Apple identity token header is invalid.");
  }

  const jwk = await appleKeyFor(header.kid);
  if (!jwk) {
    throw new AppleTokenError("Apple signing key was not found.");
  }

    const publicKey = createPublicKey({
      key: {
        kty: jwk.kty,
        n: jwk.n,
        e: jwk.e,
        alg: "RS256",
      },
      format: "jwk",
    });
  const valid = verify(
    "RSA-SHA256",
    Buffer.from(`${parts[0]}.${parts[1]}`),
    publicKey,
    Buffer.from(parts[2], "base64url")
  );
  if (!valid) {
    throw new AppleTokenError("Apple identity token signature is invalid.");
  }

  const now = Math.floor(Date.now() / 1000);
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const expectedNonce = createHash("sha256").update(nonce).digest("hex");

  if (claims.iss !== APPLE_ISSUER) {
    throw new AppleTokenError("Apple identity token issuer is invalid.");
  }
  if (!audiences.includes(IOS_BUNDLE_ID)) {
    throw new AppleTokenError("Apple identity token audience is invalid.");
  }
  if (!claims.exp || claims.exp < now - 60) {
    throw new AppleTokenError("Apple identity token has expired.");
  }
  if (claims.iat && claims.iat > now + 60) {
    throw new AppleTokenError("Apple identity token is not valid yet.");
  }
  if (!claims.sub) {
    throw new AppleTokenError("Apple identity token is missing a subject.");
  }
  if (!claims.nonce || !safeEqual(claims.nonce, expectedNonce)) {
    throw new AppleTokenError("Apple identity token nonce does not match.");
  }

  const email = claims.email?.trim().toLowerCase();
  return {
    sub: claims.sub,
    ...(email ? { email } : {}),
    emailVerified: email ? emailIsVerified(claims.email_verified) : false,
  };
}
