import { createPrivateKey, createSign } from "node:crypto";
import http2 from "node:http2";

import { IOS_BUNDLE_ID } from "@/utils/auth/ios-app";
import { pushSubscriptionModel } from "@/models/PushSubscription";
import type { PushSubscriptionRecord } from "@/schemas/pushSubscriptionSchema";
import type { ApnsEnvironment } from "@/utils/push/iosEndpoint";

type AlertPayload = {
  title: string;
  body: string;
  url?: string;
};

const TOKEN_TTL_MS = 50 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;

const DROP_REASONS = new Set(["BadDeviceToken", "Unregistered", "ExpiredToken"]);

type ApnsConfig = {
  keyId: string;
  teamId: string;
  privateKey: string;
  topic: string;
};

let cachedJwt: { token: string; expiresAt: number; keyId: string } | null = null;

function readConfig(): ApnsConfig | null {
  const keyId = process.env.APNS_KEY_ID?.trim();
  const teamId = process.env.APNS_TEAM_ID?.trim();
  const privateKey = normalizePem(process.env.APNS_PRIVATE_KEY ?? "");
  if (!keyId || !teamId || !privateKey.includes("PRIVATE KEY")) return null;
  return {
    keyId,
    teamId,
    privateKey,
    topic: IOS_BUNDLE_ID,
  };
}

function normalizePem(value: string) {
  let pem = value.trim();
  if (
    (pem.startsWith('"') && pem.endsWith('"')) ||
    (pem.startsWith("'") && pem.endsWith("'"))
  ) {
    pem = pem.slice(1, -1);
  }
  return pem.replace(/\\n/g, "\n");
}

function base64url(value: string | Buffer) {
  const buffer = typeof value === "string" ? Buffer.from(value) : value;
  return buffer.toString("base64url");
}

function signJwt(config: ApnsConfig) {
  const now = Date.now();
  if (
    cachedJwt &&
    cachedJwt.keyId === config.keyId &&
    cachedJwt.expiresAt > now
  ) {
    return cachedJwt.token;
  }

  const header = base64url(JSON.stringify({ alg: "ES256", kid: config.keyId }));
  const claims = base64url(
    JSON.stringify({
      iss: config.teamId,
      iat: Math.floor(now / 1000),
    })
  );
  const unsigned = `${header}.${claims}`;
  const signer = createSign("SHA256");
  signer.update(unsigned);
  signer.end();
  const signature = signer.sign({
    key: createPrivateKey(config.privateKey),
    dsaEncoding: "ieee-p1363",
  });
  const token = `${unsigned}.${base64url(signature)}`;
  cachedJwt = { token, keyId: config.keyId, expiresAt: now + TOKEN_TTL_MS };
  return token;
}

function hostFor(environment: ApnsEnvironment) {
  return environment === "sandbox"
    ? "https://api.sandbox.push.apple.com"
    : "https://api.push.apple.com";
}

type ApnsResponse = { status: number; reason: string | null };

function postAlert(
  config: ApnsConfig,
  token: string,
  environment: ApnsEnvironment,
  body: string
): Promise<ApnsResponse> {
  const jwt = signJwt(config);
  const client = http2.connect(hostFor(environment));

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error: Error | null, response?: ApnsResponse) => {
      if (settled) return;
      settled = true;
      client.close();
      if (error) reject(error);
      else resolve(response ?? { status: 0, reason: null });
    };

    client.setTimeout(REQUEST_TIMEOUT_MS, () => {
      finish(new Error("APNs request timed out"));
    });
    client.on("error", (error) => {
      finish(error instanceof Error ? error : new Error("APNs connection failed"));
    });

    const req = client.request({
      ":method": "POST",
      ":path": `/3/device/${token}`,
      authorization: `bearer ${jwt}`,
      "apns-topic": config.topic,
      "apns-push-type": "alert",
      "apns-priority": "10",
    });

    let status = 0;
    let data = "";
    req.setEncoding("utf8");
    req.on("response", (headers) => {
      const raw = headers[":status"];
      status = typeof raw === "number" ? raw : Number(raw ?? 0);
    });
    req.on("data", (chunk) => {
      data += chunk;
    });
    req.on("error", (error) => {
      finish(error instanceof Error ? error : new Error("APNs request failed"));
    });
    req.on("end", () => {
      let reason: string | null = null;
      if (data) {
        try {
          const parsed = JSON.parse(data) as { reason?: unknown };
          if (typeof parsed.reason === "string") reason = parsed.reason;
        } catch {
          reason = null;
        }
      }
      finish(null, { status, reason });
    });
    req.end(body);
  });
}

export async function sendApnsToSubscriptions(
  subscriptions: PushSubscriptionRecord[],
  payload: AlertPayload
): Promise<{ sent: number; failed: number }> {
  const config = readConfig();
  if (!config) {
    console.error(
      "APNs is not configured. Set APNS_KEY_ID, APNS_TEAM_ID, and APNS_PRIVATE_KEY."
    );
    return { sent: 0, failed: 0 };
  }

  const body = JSON.stringify({
    aps: {
      alert: {
        title: payload.title,
        body: payload.body,
      },
      sound: "default",
    },
    url: payload.url ?? "/dashboard/bookings",
  });

  let sent = 0;
  let failed = 0;

  await Promise.all(
    subscriptions.map(async (subscription) => {
      if (
        !subscription.token ||
        (subscription.apnsEnvironment !== "sandbox" &&
          subscription.apnsEnvironment !== "production")
      ) {
        failed += 1;
        return;
      }

      try {
        const result = await postAlert(
          config,
          subscription.token,
          subscription.apnsEnvironment,
          body
        );
        if (result.status === 200) {
          sent += 1;
          return;
        }

        failed += 1;
        const dropped = result.status === 410 || DROP_REASONS.has(result.reason ?? "");
        if (dropped) {
          await pushSubscriptionModel.deleteByEndpointOnly(subscription.endpoint);
        } else {
          console.error("Failed to send APNs notification:", result.status, result.reason);
        }
      } catch (error) {
        failed += 1;
        console.error("Failed to send APNs notification:", error);
      }
    })
  );

  return { sent, failed };
}
