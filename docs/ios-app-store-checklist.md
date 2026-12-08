# iOS App Store checklist

Work top to bottom. Tick a box only after that item is in the build you will archive, or in App Store Connect for that same build.

Bundle id stays `app.bridalync.stylist`. Sign in with Apple, calendar purpose strings, opt-in push, and production APNs on the release entitlements are already in the project.

## Before you archive

- [x] Add `NSCameraUsageDescription` to `ios/App/App/Info.plist`. The dashboard uploads images (profile photo, logo, payment QR, portfolio). Choosing **Take Photo** crashes the app when this key is missing. Say what the photo is for.
- [x] Add `NSPhotoLibraryUsageDescription` to the same plist, with the same kind of reason.
- [x] Add **Delete account** in Settings. Confirm before deleting, then delete the user and their personal data on the server. If invoices or booking records must stay for tax or disputes, say on that screen what is kept and for how long. Email-us-to-delete is not enough.
- [x] Add `PrivacyInfo.xcprivacy` on the app target. `NativeCalendarPlugin` uses `UserDefaults`. Declare `NSPrivacyAccessedAPICategoryUserDefaults` with reason `CA92.1`, and set tracking to false.
- [ ] Set `ITSAppUsesNonExemptEncryption` to `false` in `Info.plist`. The app uses HTTPS and SHA-256 for the Apple sign-in nonce.
- [ ] Decide device coverage. The target is iPhone and iPad, and iPhone includes landscape. Either make the dashboard usable on iPad and in landscape, or ship iPhone-only and lock portrait.
- [ ] Sync the production origin, then archive that build:

  ```bash
  export CAPACITOR_SERVER_URL=https://your-production-origin
  npx cap sync ios
  ```

  Confirm the baked URL is `https` and cleartext is off. Do not archive a build synced to `localhost`, a LAN IP, or no URL. The fallback page in `mobile/index.html` tells the reviewer to run sync.
- [ ] Bump `CURRENT_PROJECT_VERSION` in the Xcode project. It is still `1`. Each upload needs a new build number.
- [ ] Confirm Sign in with Apple is enabled on the App ID for the distribution profile.

## On a real iPhone

Use the archive build, not a debug build pointed at your Mac.

- [ ] Sign in with email and password.
- [ ] Sign in with Apple.
- [ ] Sign in with Google, and return to the app.
- [ ] Upload a photo with **Take Photo**.
- [ ] Upload a photo from the library.
- [ ] Connect Apple Calendar, allow access, and import one event.
- [ ] Deny calendar access and confirm the app explains how to turn it on in Settings.
- [ ] Turn notifications on from Settings, then off.
- [ ] Background the app, then open it again.
- [ ] Turn the network off and confirm the screen fails calmly instead of a blank WebView or the sync instructions.

## App Store Connect

- [ ] Privacy policy URL is the public `/privacy` page. It opens with no login.
- [ ] Support URL works with no login.
- [ ] Privacy labels match what the app collects: name, email, calendar event titles sent to preview, photos the stylist uploads, push token, and payment data handled by Stripe.
- [ ] Review notes include a demo stylist account (email and password) that does not need a code sent to a phone you do not control.
- [ ] Review notes say Continue with Apple is the top button, and that Apple Calendar and notifications live under Settings.
- [ ] Screenshots are from this app on a device, not the marketing site.
- [ ] Age rating is filled in.

## Leave out of this app

- [ ] Do not sell or link a Bridalync software subscription inside the app. Client payments through Stripe for in-person bridal work can stay as they are.
