# Bridalync iOS shell (Capacitor)

Run this on the Mac. The Windows machine cannot build or launch the iOS app.

The shell is a WebView around the existing Next.js app. It does not copy the dashboard into the binary. Auth (`/auth`), onboarding (`/onboarding`), and the dashboard (`/dashboard`) stay on the Next server. The public client pages stay a website.

Already in the repo:

- `capacitor.config.ts` reads `CAPACITOR_SERVER_URL` and opens `/dashboard`
- `mobile/index.html` is the fallback page when that URL was not synced
- `@capacitor/core`, `@capacitor/ios`, and `@capacitor/cli` are installed (Capacitor 8.6.3)
- Bundle id is `app.bridalync.stylist`. Do not change it once a build has been installed or submitted

Not in this pass: Apple Calendar import, subscriptions, and push. Android is not part of this shell.

## Stop if the Mac is below these versions

Capacitor 8.6.3 needs:

- Node.js 22 or newer (`node -v`)
- Xcode 26 or newer (`xcodebuild -version`)
- macOS that can run that Xcode

If either version is older, stop and report both versions. Do not downgrade Capacitor and do not keep going.

## One-time setup

1. Install Xcode from the App Store, open it once, and let it install the extra components. Then install the simulator runtime it asks for.
2. Clone this repo and copy the project `.env` onto the Mac. `.env` is gitignored. Login and the dashboard will not work without it (`APP_URL`, `AUTH_SECRET`, Mongo, and the rest).
3. Install dependencies:

```bash
npm install
```

4. Generate the Xcode project once. This creates `ios/`. Commit that folder afterwards (build output is already gitignored):

```bash
npx cap add ios
```

## Every time you want the app on the simulator

Use the iOS Simulator first. It shares the Mac's `localhost`, so the session cookie and `APP_URL` line up. A physical iPhone is a later step.

1. In `.env`, set `APP_URL` to the same origin the WebView will load, with no path:

```bash
APP_URL=http://localhost:3000
```

`APP_URL` is what the server uses for profile links, payment links, and Google redirects. If it stays on the production URL, those links leave the local app.

2. Start Next (leave it running):

```bash
npm run dev
```

3. In a second terminal, from the repo root, point the shell at that server and copy the config into the iOS project. The URL is baked in at sync time. Changing it later means running sync again and rebuilding in Xcode.

```bash
export CAPACITOR_SERVER_URL=http://localhost:3000
npx cap sync ios
npx cap open ios
```

`CAPACITOR_SERVER_URL` must be the origin only. `capacitor.config.ts` adds `/dashboard`. Do not commit a URL into `capacitor.config.ts`.

4. In Xcode:

- Destination: an iPhone simulator (iPhone 16 or newer is fine)
- Signing: the App target, Signing & Capabilities, your Apple ID team. The simulator runs with a personal team. A paid Apple Developer account is only needed for a device or TestFlight
- Press Run

The simulator should show the Bridalync auth page or the dashboard, not the cream page that says the shell has no server URL. That cream page means sync ran without `CAPACITOR_SERVER_URL`.

5. Sign in with email and password. The session cookie (`bridalync_session`) is set by `POST /api/auth/login` and works over `http://localhost` in `next dev` because the cookie is only marked `Secure` in production.

After the first successful run, UI edits hot-reload from `npm run dev`. Native config changes (`capacitor.config.ts`, plugins, bundle id) need `npx cap sync ios` and another Run in Xcode.

## Physical iPhone

Do this only after the simulator works. The phone cannot open the Mac's `localhost`.

1. Mac and iPhone on the same Wi-Fi.
2. Find the Mac's LAN IP (System Settings, Network, or `ipconfig getifaddr en0`).
3. Start Next on all interfaces. The default `npm run dev` listens on localhost only:

```bash
npx next dev -H 0.0.0.0
```

4. Set both values to that IP and sync again:

```bash
# .env
APP_URL=http://192.168.x.x:3000

export CAPACITOR_SERVER_URL=http://192.168.x.x:3000
npx cap sync ios
```

5. In Xcode, pick the connected iPhone. Signing needs a development team. Trust the developer certificate on the phone the first time (Settings, General, VPN & Device Management).

`cleartext` is turned on in `capacitor.config.ts` only when the URL is `http://`, which is what allows this local HTTP traffic.

## What this shell does not do yet

- Apple Calendar import, subscriptions, and push. Those are later native plugins.
- Android. A Play shell can reuse this config later. Do not add the `android/` project in this pass.

Google sign-in and Google Calendar connect open in the system authentication sheet (`ASWebAuthenticationSession`), then return to the app with a one-time code. Continue with Apple uses the native Sign in with Apple sheet. Both need a new Xcode run after this code is on the Mac (`npx cap sync ios` is only required if native files were not already in the Xcode project).

Sign in with Apple needs the capability on the App ID `app.bridalync.stylist`. The entitlement is in `ios/App/App/App.entitlements`. A paid Apple Developer team is required. A personal team cannot enable Sign in with Apple. Do not enable `CapacitorHttp` or `CapacitorCookies`.

## Leave these alone

- `appId` stays `app.bridalync.stylist`.
- `webDir` stays `mobile`. Do not point it at `.next` or `out`. This app is not a static export.
- Do not set `plugins.CapacitorHttp.enabled` or `plugins.CapacitorCookies.enabled`.
- Do not put `server.url` in the committed config. It is read from `CAPACITOR_SERVER_URL` at sync time.
- Client booking pages (`/[username]`) are not part of the app. Links to them can open in Safari.
