# Alanzalon POS — Android tablet app

Native Android shell (Java WebView, no extra dependencies) that loads the
live POS at https://alanzalon-pos.vercel.app full-screen. Every web release
reaches installed tablets instantly — no APK reinstall for POS updates.
Login/session persist (cookies + DOM storage); the device stays on its
chosen station. Screen stays awake; system bars hide (swipe to reveal).
File uploads (logo/product photos) work through the system file picker.
Offline, it serves the POS build bundled in the APK instead (see
"Offline mode" below), so the POS cold-starts with no internet.

## Build
Requires JDK 17 + Android SDK (platform 35, build-tools 35).
Release signing reads `~/workspace/alanzalon-android-signing/signing.properties`
(kept OUTSIDE the repo — never commit the keystore).

    ./build-offline-web.sh   # rebuild bundled offline POS (every release)
    ./build-apk.sh
    # APK: ~/workspace/your_files/v<versionName>-Alanzalon-POS.apk

    gradle :app:assembleRelease
    # APK: app/build/outputs/apk/release/ (archivesName carries the version)

## APK versioning / naming
Deliverables are named **`v<versionName>-Alanzalon-POS.apk`** — version
first, then the app name (no unversioned `Alanzalon-POS.apk`), so the latest build is
obvious at a glance: the highest version number in
`~/workspace/your_files/` is the newest. The version in the filename always
matches the `versionName` inside the APK (check with
`aapt2 dump badging <apk>`).

On every release, bump `versionCode` (+1) and `versionName` in **both**
places and keep them in sync:
- `VERSION_CODE` / `VERSION_NAME` at the top of `build-apk.sh`
- `appVersionCode` / `appVersionName` at the top of `app/build.gradle`

Current release: **v1.2.3 (code 9)** → `v1.2.3-Alanzalon-POS.apk`.
Earlier builds (v1.0.0, v1.0.1) were overwritten at the old unversioned
path and no longer exist as files.

## "What's new" update notes
On the first launch after an install/update, the app shows a
**"What's new"** screen listing what changed, with an
"OK, got it" button. It shows **once per new version** (the
last-seen versionCode is stored in SharedPreferences and saved when OK
is tapped; closing the app before OK shows it again next launch).
Skipping versions shows cumulative notes since the last seen version.
Fresh installs get a welcome + the current version's notes only;
upgrading from a build without this feature (no stored value) shows
only the current version's notes.

**On every release**, add a changelog entry in `MainActivity.java`
(the `CHANGELOG` map near the top), keyed by the new `versionCode`:

    CHANGELOG.put(8, new String[]{"1.2.2",
            "First new update, in English.",
            "Second new update."});

First element is the `versionName`; the rest are bullets shown to the
owner/staff. Write them in English, short and concrete — what changed
for the user, not implementation details. Bump the version (both
places above) in the same release, or the notes will never trigger.

## Install (sideload)
Copy the APK to the tablet/phone, open it, allow "Install unknown apps"
for the Files app when prompted, then Install. Log in and pick the Station.

## Local connection (IP / shop Wi-Fi) — v1.1.0
The Cashier app hosts a small native HTTP server (`LocalServer.java`,
port **8787**) so station devices get tickets directly inside the shop,
fast even with weak/no internet. Cloud (Supabase) sync continues in
parallel as backup/sync of record.

How it works:
- Cashier device (Android app, device = Cashier): the web app starts the
  server through the `AlanzalonLocal` JS bridge (only the POS site may
  control it), publishes shop snapshots (catalog, settings, store, cart,
  pending + today's orders), and polls for station actions. Admin ->
  POS Settings shows the Cashier **IP address + 6-digit pairing code**
  (auto-created by an owner/admin Cashier; syncs via settings, so
  stations usually learn the code from the cloud automatically).
- Station/Customer device: "Connect as Station" on the Log In page ->
  type the Cashier IP + pairing code -> choose its station/Customer
  display. The device
  long-polls `GET /state` and POSTs Mark Ready / Recall to `/action`.
  The Cashier applies actions to the shared store, so they also enter
  the normal cloud queue. Customer display also receives the Cashier
  cart locally.
- Auth: every `/state` and `/action` request needs the business id +
  pairing code headers. Wrong code = 401. Action ids are UUIDs and
  deduped on the Cashier; snapshots carry applied action ids so
  stations clear their retry queue. Merge rules live in
  `src/lib/local-transport.ts` (snapshot wins for known orders,
  local-only orders survive, unacknowledged station actions re-apply
  on top — no duplicates, no resurrected tickets).
- Fallback: Cashier unreachable = station keeps working cloud-only,
  exactly as before. Headers show a Local connected / Cloud only chip;
  the Cashier header shows its server IP + connected station count.

Honest limits of v1:
- The Cashier app must stay open (screen stays awake) and both devices
  must be on the same Wi-Fi. Cashier off/asleep = no local server;
  stations fall back to cloud. No foreground service yet, so Android
  may stop the server if the app is backgrounded for long.
- Since v1.2.0 the POS itself is bundled in the APK (offline mode
  below), so a cold start with zero internet opens the POS. The
  device must still have logged in and opened the business once
  online so the session, catalog, and snapshot exist on-device.
- LAN traffic is plain HTTP with a pairing code — it stops random
  Wi-Fi devices from reading/injecting, but it is not encryption.
  Use a trusted shop network; regenerate the code in POS Settings if
  it leaks (stations must re-enter the new code).
- The Cashier IP can change when the router reassigns it; re-enter it
  on stations, or reserve a fixed IP for the Cashier tablet in the
  router. No QR pairing yet — manual IP entry.
- Only the Android Cashier app can host the server (a browser tab
  cannot listen on a socket). Station devices can be the app or a
  browser on the same Wi-Fi, but the app is recommended (mixed-content
  rules are relaxed in the shell for the LAN address).

## Offline mode — v1.2.0
The POS web build (TanStack Start SPA shell + client assets,
`vite.android.config.ts`) ships inside the APK under
`assets/www/client` (~1.7 MB; APK grew 1.45 MB → 2.27 MB). Rebuild it
on every release with `./build-offline-web.sh` before `./build-apk.sh`
(the APK build fails loudly if the bundle is missing).

How it works:
- Online (validated internet): the shell loads the live site as
  before, so web releases still reach tablets instantly.
- Offline cold start (airplane mode, or shop Wi-Fi without validated
  internet), or if the live load fails mid-start: the shell serves
  the bundled build by intercepting same-origin requests
  (`shouldInterceptRequest`). Same origin
  (https://alanzalon-pos.vercel.app) means the saved login, POS
  snapshot, device/station choice, pairing code, and cloud queue in
  localStorage all carry over — no re-login, no data split.
- Saved login offline: the Supabase access token expires within the
  hour and cannot refresh offline, so the web app caches the last
  signed-in user + their businesses (`src/lib/offline-cache.ts`) and
  opens the saved snapshot when the session/cloud lookup fails. This
  grants no cloud access (RLS still guards cloud calls); it only
  opens the device's own data. Cleared on sign-out. A clean
  signed-out state while online still shows the login screen.
- Orders taken offline queue on-device (existing cloud queue) and
  sync automatically when internet returns; the SyncBanner shows an
  Offline indicator with the queued count. Stations keep working via
  the local IP connection with no internet at all.
- Opening animation, what's-new, logo toggle, local server, and
  pairing all work offline (store-logo/product images hosted in
  Supabase Storage won't load offline; branding falls back to the
  bundled AE logo).

Honest limits:
- First-ever login and first business open still need internet.
- The bundled POS is as new as the APK. Online devices get live web
  updates instantly; a device that stays offline runs the bundled
  version until it next opens with internet (or a newer APK).
  Rebuild the bundle + bump the APK version when offline devices
  must get a web fix.
- If the live site is newer than the bundle and changes the saved
  snapshot shape incompatibly, an offline open on the older bundle
  could misread it — keep snapshot changes backward-compatible.
- Fonts load from Google Fonts online; offline the POS falls back to
  system fonts (layout unchanged).
