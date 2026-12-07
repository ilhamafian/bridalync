import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Local iOS shell. The WebView loads the Next.js app at CAPACITOR_SERVER_URL
 * (set on the Mac before `npx cap sync ios`). Nothing is bundled: dashboard,
 * auth, and onboarding stay on the Next server.
 *
 * Leave CapacitorHttp and CapacitorCookies disabled. Turning them on replaces
 * fetch and document.cookie and drops the httpOnly session cookie.
 */
const serverUrl = process.env.CAPACITOR_SERVER_URL?.trim().replace(/\/$/, "");

function dashboardUrl(url: string) {
  const parsed = new URL(url);
  if (parsed.pathname === "/" || parsed.pathname === "") {
    parsed.pathname = "/dashboard";
  }
  return parsed.toString();
}

const config: CapacitorConfig = {
  appId: "app.bridalync.stylist",
  appName: "Bridalync",
  webDir: "mobile",
  appendUserAgent: " BridalyncIOS",
  backgroundColor: "#FFFEFB",
  ios: {
    preferredContentMode: "mobile",
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
  server: serverUrl
    ? {
        url: dashboardUrl(serverUrl),
        cleartext: serverUrl.startsWith("http://"),
        allowNavigation: [new URL(serverUrl).hostname],
      }
    : undefined,
};

export default config;
