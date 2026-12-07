export type ApnsEnvironment = "sandbox" | "production";

/** Stable id for an APNs device token. Upserts key off this, same as a web push endpoint. */
export function iosPushEndpoint(environment: ApnsEnvironment, token: string) {
  return `apns://${environment}/${token.trim().toLowerCase()}`;
}
