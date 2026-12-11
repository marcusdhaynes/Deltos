# Deltos Android APK — one-click beta build

## Download an installable test APK

Open [Installable Android APK](https://github.com/marcusdhaynes/Deltos/actions/workflows/android-apk.yml), select **Run workflow** on **main**, and open the resulting run. Once **Build and verify APK** succeeds, download the **Deltos-Android-Installable-APK** artifact and extract the ZIP. It contains **Deltos-Android-Beta.apk**, an Android-installable, cryptographically signed APK.

The workflow runs automatically when the website UI (`index.html`), Tauri app, icon, package manifest, or Android workflow changes. It is independent of the older **Native build checks**, which uploaded an *unsigned* release APK that cannot be installed normally.

The artifact is an **Android beta package**, not a Google Play production release.

## Test installation

Copy `Deltos-QA.apk` to a device you control and open it in Files. Android may ask for permission to install from that source. Keep Play Protect enabled. The isolated QA package does not overwrite an installed Deltos production-package app.

## Important Gmail limitation

The present Android wrapper successfully *compiles*, but native Google login is not production ready:

- `src-tauri/src/lib.rs` has no native OAuth receiver/plugin implementation.
- In `index.html`, the Tauri login path `Ke()` depends on an unconfigured OAuth client and invokes unimplemented `oauth_listen`/`oauth_wait_code` commands.
- Google's OAuth service does not allow Google account authorization inside an app-controlled WebView (possible `403 disallowed_useragent`).
- The secure persistent-login backend has not been verified as connected to this APK.

**Do not market this as a fully functioning Gmail client.** Demo UI testing and packaging can be verified independently. To enable Gmail, register an Android OAuth client with Google for `com.marcusdhaynes.deltos` and the actual signed certificate fingerprints; implement authorization in Chrome Custom Tabs or the system browser with a verified native callback and PKCE; then test account connection, renewal, logout, message rendering, sending, drafts, deletion, and the four-way gestures on Android.

See the [Google WebView OAuth policy](https://developers.googleblog.com/en/upcoming-security-changes-to-googles-oauth-20-authorization-endpoint-in-embedded-webviews/) and [Tauri Android distribution](https://tauri.app/distribute/google-play/).

Features that currently depend on the browser being open (e.g. scheduled sends/reminders) also need a genuine Android background scheduler and notification implementation before being advertised as reliable when the app is closed.

## Acceptance checklist

1. GitHub APK build succeeds and Android `apksigner verify` passes.
2. Install on a real Android device, launch, rotate screen, background/foreground app and reboot.
3. Run Inbox, Triage, Starred, Opened, Drafts, Trash, filters and four-way swipe controls; confirm stamps and touch hit areas.
4. Complete **system-browser-based** Google OAuth and verify token refresh after an hour and after process death. (Not implemented yet.)
5. Exercise live Gmail send/undo/delete/draft actions with disposable test accounts.
6. Verify release signing identity remains stable between versions and install an update without uninstalling.
7. Verify notifications, reminders and scheduled actions while backgrounded or force-closed; do not promise background behavior if unimplemented.

### Existing test installations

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
keys. Establish the fixed update pointer `deltos-update.json` on the
`android-update-feed` GitHub branch using only signed, version-pinned APK artifacts with tags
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

### Protected signed staging (no release publication)

The same workflow includes a manual staging job gated to an explicitly approved full
`main` SHA and the owner-controlled `android-production` GitHub environment. Before
using the staging job, the owner must configure that environment with required reviewers,
prevent self-review, restrict deployments to protected `main`, and configure:

- Secrets `ANDROID_KEYSTORE_B64`, `ANDROID_STORE_PASSWORD`, and optional
  `ANDROID_KEY_PASSWORD` if different. Keep an owner-managed offline backup; do not
  paste signing material into chat, a commit, a PR, or a workflow log.
- Variables `ANDROID_SIGNER_SHA256` and `ANDROID_KEY_ALIAS`; the alias may instead
  be a secret. Record the certificate fingerprint from the independently trusted
  publisher certificate, not a downloaded temporary beta.

The staging job never falls back to a test key and has a read-only token. It emits a
seven-day signed staging artifact and manifest, not a release. First-baseline mode
requires no existing feed and a positive Android versionCode. Successor mode requires
an intact feed with the identical pinned signer, an immutable previous release with a matching
GitHub asset SHA-256, and a strictly higher versionCode. Both modes reject an occupied
candidate release or Git tag. The normal QA job is separate, always uses a different app ID
and temporary key, never reads the protected environment, and never publishes snapshots.

Publication remains a separate owner-controlled step. Enable immutable GitHub releases
first. Stage a release in draft; confirm its uploaded APK size and SHA-256, pinned signer,
identity/version and exact git commit match the staging record; then publish the immutable
version release. Advance the channel pointer with a non-forced commit to the separately protected
`android-update-feed` branch only after the signed immutable APK is reachable and the eligible
upgrade has been qualified. Do not use a mutable Release asset for the pointer: repository
immutability applies to new published releases. Treat
a missing pointer as temporarily unavailable, never as permission to download an unverified
fallback. GitHub's latest generic cross-platform snapshot is not the Android channel.

### Legacy data and auth boundary

For a **same-signer** in-place upgrade, Android retains app-private data and WebView storage.
The published 0.1.238 and 0.1.239 were signed with unrelated temporary keys, so a newly signed
baseline cannot replace either one in place. We did not find a supported app-level export/import
path in those builds. Do not ask a user to remove a working installation or alter device security
settings on the assumption of a restore. Android must not be made to share private storage
between unrelated signers.

Only data confirmed present in Gmail can be recovered through a fresh, independently verified
login (for example mail, labels, and server-synced drafts). Device-only WebView settings and
local scheduling, reminders, and pending local mailbox operations cannot be assumed recoverable.
OAuth access tokens and local auth sessions are credentials, not migration material; never export
them. The current native Tauri wrapper also does not register the
`oauth_listen`/`oauth_wait_code` commands that its WebView Google login invokes, so a successful
APK install does not imply fresh Google login works. Before recommending migration to a first
production baseline, test the system-browser login path and verify what data actually reappears
on a disposable account. A simultaneous isolated QA app is not a data-migration tool.

The signed staging job additionally blocks **before signing** until the owner-reviewed
`ANDROID_NATIVE_AUTH_QUALIFIED_SHA` names the exact approved commit after a real native
system-browser login and same-account restore test, and
`ANDROID_AUTH_BACKEND_ORIGIN` is explicitly configured and passes its read-only health
and unauthenticated token checks. These values are not bypass switches. The known
Render blueprint hostname returned HTTP 404 for both endpoints on Dec 7 and the
current native bridge is incomplete, so do not set the qualification variable or promote
a signed candidate now. The isolated updater fixture does not test Gmail auth.

### Separate Deltos Stable package

The proposed long-lived app ID is `com.marcusdhaynes.deltos.stable`. Its launcher
label is **Deltos Stable**. It leaves an existing v0.1.239 app
(`com.marcusdhaynes.deltos`) installed, independent of either package's signing
key. The stable app is a separate installation, not a migration. Keep the older
app installed if it holds unsynced data, settings, reminders or queued actions.

The fixture exercises the actual proposed stable app ID and v1→v2 with one
disposable key confined to the CI emulator. It also installs the exact public
v0.1.239 APK and verifies each package's original install timestamp and separate
test data marker. The normal downloadable QA package retains a separate
`updaterqa` ID; the fixture key and APKs are never uploaded. Android's normal
**Allow from this source** selection for Deltos Stable is the update opt-in.
The updater does not set that permission, launch an installer prompt, or change
Play Protect. Sign-in qualification and owner-controlled production key enrollment
remain prerequisites, not actions performed by this branch.
