/** Bundle id of the Capacitor iOS shell. Also the Sign in with Apple audience. */
export const IOS_BUNDLE_ID = "app.bridalync.stylist";

/** Custom scheme ASWebAuthenticationSession watches for after Google returns. */
export const IOS_AUTH_SCHEME = "bridalync";

export function iosAuthCallback(query: Record<string, string>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value) params.set(key, value);
  }
  const qs = params.toString();
  return qs ? `${IOS_AUTH_SCHEME}://auth?${qs}` : `${IOS_AUTH_SCHEME}://auth`;
}
