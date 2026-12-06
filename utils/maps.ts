import type { NavigationApp } from "@/schemas/settingSchema";

export function buildWazeNavigateUrl(lat: number, lng: number) {
  return `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`;
}

export function buildWazeDeepLink(lat: number, lng: number) {
  return `waze://?ll=${lat},${lng}&navigate=yes`;
}

export function buildGoogleMapsNavigateUrl(lat: number, lng: number) {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

type MobileNavigationPlatform = "ios" | "android";

function mobileNavigationPlatform(): MobileNavigationPlatform | null {
  if (typeof navigator === "undefined") return null;
  const ua = navigator.userAgent || "";
  if (/Android/i.test(ua)) return "android";
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) {
    return "ios";
  }
  return null;
}

/** Turn-by-turn in the Google Maps app. iOS and Android use different URL schemes. */
export function buildGoogleMapsDeepLink(
  lat: number,
  lng: number,
  platform: MobileNavigationPlatform
) {
  if (platform === "ios") {
    return `comgooglemaps://?daddr=${lat},${lng}&directionsmode=driving`;
  }
  return `google.navigation:q=${lat},${lng}`;
}

function openWeb(url: string) {
  const opened = window.open(url, "_blank", "noopener,noreferrer");
  if (!opened) window.location.href = url;
}

function openWaze(lat: number, lng: number) {
  const wazeApp = buildWazeDeepLink(lat, lng);
  const wazeWeb = buildWazeNavigateUrl(lat, lng);
  const googleMaps = buildGoogleMapsNavigateUrl(lat, lng);

  const startedAt = Date.now();
  window.location.href = wazeApp;

  window.setTimeout(() => {
    // If the page is still here, Waze app likely didn't open — try web, then Google.
    if (Date.now() - startedAt < 1600) {
      const wazeWindow = window.open(wazeWeb, "_blank", "noopener,noreferrer");
      if (!wazeWindow) {
        window.open(googleMaps, "_blank", "noopener,noreferrer");
      }
    }
  }, 700);
}

function openGoogleMaps(lat: number, lng: number) {
  const web = buildGoogleMapsNavigateUrl(lat, lng);
  const platform = mobileNavigationPlatform();
  if (!platform) {
    openWeb(web);
    return;
  }

  const startedAt = Date.now();
  window.location.href = buildGoogleMapsDeepLink(lat, lng, platform);

  window.setTimeout(() => {
    if (Date.now() - startedAt < 1600) {
      openWeb(web);
    }
  }, 700);
}

/** Opens directions in the stylist's saved navigation app. */
export function openNavigation(app: NavigationApp, lat: number, lng: number) {
  if (app === "google_maps") {
    openGoogleMaps(lat, lng);
    return;
  }
  openWaze(lat, lng);
}

export function isNavigableLocation(location: {
  placeId?: string;
  location?: { lat: number; lng: number };
} | null | undefined) {
  if (!location?.location) return false;
  if (location.placeId === "travel-disabled") return false;
  const { lat, lng } = location.location;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat === 0 && lng === 0) return false;
  return true;
}
