# Deltos Android APK — one-click beta build

## Download an installable test APK

Open [Installable Android APK](https://github.com/marcusdhaynes/Deltos/actions/workflows/android-apk.yml), select **Run workflow** on **main**, and open the resulting run. Once **Build and verify APK** succeeds, download the **Deltos-Android-Installable-APK** artifact and extract the ZIP. It contains **Deltos-Android-Beta.apk**, an Android-installable, cryptographically signed APK.

The workflow runs automatically when the website UI (`index.html`), Tauri app, icon, package manifest, or Android workflow changes. It is independent of the older **Native build checks**, which uploaded an *unsigned* release APK that cannot be installed normally.

The artifact is an **Android beta package**, not a Google Play production release.

## Test installation

Copy `Deltos-Android-Beta.apk` to an Android phone. Open it in Files and permit installation from that source if Android asks. Use a device you control. Don't disable Play Protect to bypass a detected threat. If updating a previous beta with a *different signing key*, uninstall the old app first; its local data will be deleted. Always export/backup anything important before uninstalling.

## Important Gmail limitation

The present Android wrapper successfully *compiles*, but native Google login is not production ready:

- `src-tauri/src/lib.rs` has no native OAuth receiver/plugin implementation.
- In `index.html`, the Tauri login path `Ke()` depends on an unconfigured OAuth client and invokes unimplemented `oauth_listen`/`oauth_wait_code` commands.
- Google's OAuth service does not allow Google account authorization inside an app-controlled WebView (possible `403 disallowed_useragent`).
- The secure persistent-login backend has not been verified as connected to this APK.

**Do not market this as a fully functioning Gmail client.** Demo UI testing and packaging can be verified independently. To enable Gmail, register an Android OAuth client with Google for `com.marcusdhaynes.deltos` and the actual signed certificate fingerprints; implement authorization in Chrome Custom Tabs or the system browser with a verified native callback and PKCE; then test account connection, renewal, logout, message rendering, sending, drafts, deletion, and the four-way gestures on Android.

See the [Google WebView OAuth policy](https://developers.googleblog.com/en/upcoming-security-changes-to-googles-oauth-20-authorization-endpoint-in-embedded-webviews/) and [Tauri Android distribution](https://tauri.app/distribute/google-play/).

Features that currently depend on the browser being open (e.g. scheduled sends/reminders) also need a genuine Android background scheduler and notification implementation before being advertised as reliable when the app is closed.

## Long-lived signing identity for seamless updates

The workflow generates a *temporary signing certificate for each run* unless the owner adds these four protected [GitHub Actions secrets](https://github.com/marcusdhaynes/Deltos/settings/secrets/actions):

- `DELTOS_ANDROID_KEYSTORE_BASE64`: Base64 content of a private Android keystore file
- `DELTOS_ANDROID_KEYSTORE_PASSWORD`: The keystore password
- `DELTOS_ANDROID_KEY_ALIAS`: The key's alias
- `DELTOS_ANDROID_KEY_PASSWORD`: The private key password (optional if same as keystore password)

Never commit keystore files or passwords. Keep a secure offline backup of the signing key; losing the release key blocks seamless upgrades of independently distributed APKs. Once configured, GitHub Actions signs future builds with the same certificate. The workflow does not create Google OAuth credentials or change the Google Play enrollment/verification requirements.

For Play Store distribution, also prepare a signed **AAB**, privacy policies, required Google verification and Play Console release testing. A properly signed APK alone does not meet these requirements.

## Acceptance checklist

1. GitHub APK build succeeds and Android `apksigner verify` passes.
2. Install on a real Android device, launch, rotate screen, background/foreground app and reboot.
3. Run Inbox, Triage, Starred, Opened, Drafts, Trash, filters and four-way swipe controls; confirm stamps and touch hit areas.
4. Complete **system-browser-based** Google OAuth and verify token refresh after an hour and after process death. (Not implemented yet.)
5. Exercise live Gmail send/undo/delete/draft actions with disposable test accounts.
6. Verify release signing identity remains stable between versions and install an update without uninstalling.
7. Verify notifications, reminders and scheduled actions while backgrounded or force-closed; do not promise background behavior if unimplemented.

### Release signing gate and existing test installations

The permanent snapshot upload requires persistent signing credentials **and** a matching
`DELTOS_ANDROID_CERT_SHA256` repository variable (the verified publisher certificate SHA-256,
not a password or key). Obtain the fingerprint independently from the approved key's public
certificate; do not copy a fingerprint out of an untrusted or temporary test build. APKs signed
with a generated test key remain CI artifacts and are not uploaded to a public snapshot.
Once a versioned public asset exists, the workflow will not overwrite it.

The public 0.1.238 and 0.1.239 test APKs have different certificates, so Android rejects an
over-the-top transition between them regardless of version or install permission. Configuring
a persistent publisher key cannot repair a device's incompatible signing history. Do not
uninstall a working copy until important local data has been exported and a migration plan
is verified. No zero-touch updater is enabled by this signing guard. It needs two consecutive,
compatible publisher-signed builds and an in-place background install test that preserves data.

### Candidate background updater (not enabled on the qualification branch)

The Android 12+ updater is generated from `native/android/DeltosUpdates.java`
when building the Tauri APK. The existing **Installable Android APK** workflow
compiles branch `verify/deltos-android-updater` with package
`com.marcusdhaynes.deltos.updaterqa`, an empty publisher pin, and a temporary
QA signing key; it cannot update a real Deltos installation. Neither that
artifact nor the workflow creates a public update channel. Existing Gmail OAuth
limitations are unchanged.

For a fresh publisher-signed baseline, first anchor the certificate and ensure
separate backup/migration instructions are verified for users of old temporary
keys. Establish the fixed GitHub Releases feed asset
`deltos-android-feed/deltos-update.json` in the existing Actions release job,
using only signed, version-pinned APK artifacts with tags
`deltos-android-<versionCode>` and file name `Deltos.apk`. The release manifest
must carry `packageName`, `signerSha256`, `versionCode`, `size`, `sha256`, `tag`,
and `file`. Publish a feed pointer only after the actual release asset is
verified; do not point it at an existing temporary-key snapshot. The installed
app must have normal Android install-source permission; it does not bypass a
permission, protected installation policy, or pending approval.

Qualification required before publishing: two consecutive publisher-signed APKs
with increasing version codes; Android 14 and 16 emulators running the baseline
offline then backgrounded before network is restored; verify Android's
scheduler, install result, timestamp and existing app data, with no installer
taps, forced scheduler run, or use of ADB to install the target. If a device's
installed certificate is incompatible, never overwrite or remove the installed
copy without a verified data plan. No real silent-upgrade claim is made by a
successful build alone.

The existing APK workflow additionally compiles two tiny, separately signed QA APK versions
using the actual updater source. The isolated fixture package alone allows a local emulator
HTTP feed; the Tauri build always compiles that mode out. The GitHub-hosted emulators set
standard install-source permission as setup, install only the baseline with ADB, and wait
for Android to dispatch a fixture-only delayed background job that installs the
signed target. Production uses a persisted 15-minute periodic job instead. They verify the launcher
remains foregrounded, Android reports success, and the original install timestamp and
existing app-data marker survive. These fixture results do not qualify the production
identity or migrate an existing incompatible test install.
