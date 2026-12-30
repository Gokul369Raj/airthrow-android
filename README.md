<div align="center">

<img src="apps/desktop/electron/assets/icon.png" width="96" alt="AirThrow icon" />

# AirThrow for Android

**Ready, set, throw.** Share files **phone-to-phone** or phone-to-computer over your own Wi-Fi — with hand-gesture throw, gallery quick-grab and Catch photo. No account, no cloud, no upload. One phone can host; no laptop required.

[![Download APK](https://img.shields.io/badge/Download%20APK-v0.1.4-111111?style=for-the-badge&logo=android&logoColor=white)](https://github.com/Gokul369Raj/airthrow-android/releases/latest/download/AirThrow-v0.1.4.apk)
[![Android 10+](https://img.shields.io/badge/Android-10%2B%20%C2%B7%20API%2029-3ddc84?style=for-the-badge&logo=android&logoColor=white)](#download--install)
[![License MIT](https://img.shields.io/badge/License-MIT-f8df4e?style=for-the-badge)](LICENSE)

</div>

## Download & install

| | |
|---|---|
| **APK** | [**AirThrow-v0.1.4.apk**](https://github.com/Gokul369Raj/airthrow-android/releases/latest/download/AirThrow-v0.1.4.apk) · 42 MB |
| **Version** | 0.1.4 (versionCode 5) · package `com.airthrow.app` |
| **Requires** | Android 10 or newer (API 29+) |
| **All releases** | [github.com/Gokul369Raj/airthrow-android/releases](https://github.com/Gokul369Raj/airthrow-android/releases) |
| **SHA-256** | `c457c22d9e9fef87f00b58641b77d059cfcd0f072d75bdb465a762efd8b6df34` |

<p align="center">
  <img src="docs/apk-qr.png" width="196" alt="QR code — scan to download AirThrow-v0.1.4.apk" />
  <br />
  <sub>Scan with your phone camera to download the APK directly</sub>
</p>

### Install steps (Android phone)

1. **Download the APK** on your phone: tap the download link above, or scan the QR code with your camera and open the link in Chrome. The file `AirThrow-v0.1.4.apk` is saved to **Downloads**.
2. **Open it** from Downloads / your notification shade. If Chrome says *"Files from Chrome can't install unknown apps"*, tap **Settings → Allow from this source**, then go back and tap **Install**.
3. **Play Protect may warn** (*"Unsafe app blocked"* / *"App scan recommended"*) because this is a debug-signed build, not a Play Store release. Tap **More details → Install anyway** (or **Install without scanning**).
4. **Open AirThrow**, allow **Camera** (for hand gestures / QR scanning) and **Photos** (for the gallery) when asked. You can skip optional permissions.
5. **For auto-opening caught photos**, when you enable **Catch a photo** allow **Display over other apps** in the prompt (and notifications). This lets the caught photo jump onto the screen automatically even while you are on the home screen, in another app, or after swiping AirThrow from recents.
6. **For reliable background Catch**, allow notifications and set **Settings → Apps → AirThrow → Battery → Unrestricted** on phones with aggressive battery savers (Xiaomi/MIUI, Samsung, Oppo, Vivo, OnePlus).

## Screenshots

<p align="center">
  <img src="docs/screenshots/app-mobile.png" width="300" alt="AirThrow app on a phone" />
  &nbsp;&nbsp;
  <img src="docs/screenshots/desktop-host.png" width="760" alt="AirThrow desktop host" />
</p>

<p align="center"><em>The same AirThrow interface inside the Android app (left) and on the desktop host (right).</em></p>

## What is AirThrow?

AirThrow is a local-network file-sharing app for Android, macOS and Windows. Devices on the same Wi-Fi or hotspot pair once, then transfer files directly over an encrypted WebRTC data channel — files never go to a server or the internet.

- **Phone-to-phone hosting (new)** — tap **Host** on one phone. It runs the local signaling host on port 5173 (or a free fallback port) and shows a pairing QR + code. The other phone scans the QR or types the phone's Wi-Fi address and pairs. No laptop or desktop host needed.
- **Desktop host still supported** — an Android phone can still pair with the macOS/Windows desktop host instead.
- **Direct transfer** — pick files or photos, pick a paired device, hit Send. SHA-256 integrity, progress, retry and cancel.
- **Gesture throw (desktop host)** — pinch thumb and index finger, drag the tracked file card over a device, open your fingers to throw.
- **Gallery quick-grab (Android)** — your recent photos appear in the app's gallery. Tap a photo to open the full-screen **Grab** screen, show an **open palm**, then **close your fist** to pick it up (or hold the photo for half a second to grab it manually).
- **Catch photo (Android)** — enable **Catch a photo** on the receiving phone; the front camera watches for a **fist → open palm** and claims the thrown photo, with a "Photo waiting to be caught" banner + manual Catch button as fallback. An animated camera card shows open palm → closed fist (✊) → open palm throw (🖐) beside the Catch status.
- **Auto-open caught photo (new)** — the moment a caught photo finishes transferring, AirThrow comes to the foreground and opens the photo full-screen with a fist → open palm → thrown-photo animation. If Android or an OEM blocks the background app launch, an animated full-screen photo overlay appears instead, and the high-priority "Photo received" notification opens the same full-screen view on tap. Allow **Display over other apps** when asked (or via the button in the Catch panel) so auto-open works reliably; notifications should also be allowed.
- **Catch stays on after swipe-away** — once Catch is running, removing AirThrow from recents does **not** stop the camera gesture detector, the signaling listener or the host server. They keep running behind the ongoing notifications, and the caught photo opens automatically on screen even when the app was swiped away. Use **Stop AirThrow** / **Stop camera** in the notification (or the Catch panel's X) to actually stop.
- **Background receiving** — visible foreground services keep Android listening and hosting (and restart if the system reclaims the process), even after reboot for the listener.
- **Pair once** — identities are stored in Android Keystore; paired devices reconnect when they return to the network.

## How it works

Either **one Android phone** or a **desktop** is the host on your local Wi-Fi/hotspot. Every device still connects directly to the other over an encrypted WebRTC data channel.

```
  Android phone (Host)  ◄── same Wi-Fi / hotspot ──►  Android phone (Guest)
           │                                                │
           └────────────── direct WebRTC transfer ──────────┘

  or:  Android phone(s)  ◄── same Wi-Fi / hotspot ──►  Desktop host (macOS/Windows)
```

### Option A — Phone hosts (no laptop)

1. Connect both phones to the **same Wi-Fi or hotspot**. To use a hotspot, start it on one phone (the host can be the hotspot phone), then join it from the other phone.
2. On the host phone open **AirThrow** and tap **Host** in the top bar. The button changes to **Stop host**, the address bar shows the share URL (for example `http://192.168.1.7:5173`), and the pairing QR + temporary code open automatically. If no Wi-Fi/hotspot address is available, AirThrow asks you to join Wi-Fi or start a hotspot first.
3. On the other phone open **AirThrow**:
   - **QR:** tap **Scan QR** and scan the host's QR. The pairing dialog opens with the 12-character code already filled — tap **Pair device**.
   - **Manual:** type the host's Wi-Fi address (for example `192.168.1.7:5173`) and tap **Connect**. Then tap **Connect a device** in the app, enter the 12-character code shown on the host under *Or enter a pairing code*, and tap **Pair device**.
4. Check that the **verification number** matches on both screens and confirm on both phones. The devices are now paired.
5. **Send a photo or file** from either phone: open the in-app gallery, tap a photo → **Grab** screen → open palm / close fist (or hold the photo for half a second); or use Choose files. On the receiving phone, turn on **Catch a photo** first and allow **Display over other apps** when asked, so the photo can be caught with a fist → open palm gesture and opens automatically on screen. You can also tap **Catch** on the waiting banner.
6. To stop hosting, tap **Stop host** on the host phone. It also stops Catch and the background listener on that phone. To stop background activity without clearing the saved host, use **Stop AirThrow** in the notification.

### Option B — Desktop hosts

1. **Start a host on a computer** on the same Wi-Fi. Download the companion desktop host from [Releases](https://github.com/Gokul369Raj/airthrow-android/releases/latest):
   - **macOS (Apple Silicon)**: [`AirThrow-mac-arm64.zip`](https://github.com/Gokul369Raj/airthrow-android/releases/latest/download/AirThrow-mac-arm64.zip) — unzip and open `AirThrow.app`. It is unsigned, so right-click → **Open** on first launch.
   - **Windows (x64)**: [`AirThrow-windows-x64.zip`](https://github.com/Gokul369Raj/airthrow-android/releases/latest/download/AirThrow-windows-x64.zip) — unzip, keep the whole folder and run `AirThrow.exe`. If SmartScreen appears, choose **More info → Run anyway**.
   - Or run it from source: `npm install && npm run build && npm run desktop` (see [Build from source](#build-from-source)).
2. On the desktop host click **Connect a device** — it shows a QR code and a temporary code.
3. On your phone open **AirThrow**, tap **Scan QR** (or type the desktop address, e.g. `192.168.1.20:5173`, and tap **Connect**).
4. Check that the **verification number** matches on both screens and confirm. The devices are paired.
5. Send files or photos the same way as above.

Both devices must be on the **same Wi-Fi/hotspot**. Guest Wi-Fi, VPNs and routers with AP/client isolation block local device traffic. The host (phone or desktop) must stay running; the desktop app can live in the tray.

### Keeping Catch alive in the background

- Catch runs in a dedicated **foreground camera service** with a visible notification. Removing AirThrow from recents does not stop it, the listener, or the signaling host (`stopWithTask="false"`, sticky services, and the bundled WebView is detached from the Activity and kept alive by the session).
- When the caught photo arrives, AirThrow tries to launch its photo view automatically. Android only allows background activity launches when **Display over other apps** (`SYSTEM_ALERT_WINDOW`) is granted, so grant it on first Catch setup. With that permission the app opens by itself; if an OEM still blocks it, an animated full-screen overlay shows the photo and tapping it opens AirThrow. A high-priority notification is posted as a final fallback.
- Explicitly stopping AirThrow (notification **Stop AirThrow**, **Stop camera**, **Stop host**, or the Catch panel's X) clears the saved Catch flag and stops the services.
- Android and phone manufacturers can still reclaim background work. If your phone kills the camera after swiping, open **Settings → Apps → AirThrow** and:
  - set **Battery → Unrestricted** (or turn off battery optimization / "Pause app activity if unused");
  - lock AirThrow in the recents screen on MIUI/ColorOS/One UI;
  - keep the ongoing notification visible.
- A force-stop from Android Settings or a reboot always stops everything; Android forbids apps from silently starting the camera in the background. Reopen AirThrow (or enable Catch again) after a reboot.

## Permissions

| Permission | Why |
|---|---|
| Internet / network state | Local Wi-Fi connection, hosting the local signaling server and WebRTC; no remote servers |
| Camera | Hand-gesture tracking (on-device MediaPipe), Catch camera service and QR pairing |
| Photos / media | In-app gallery and choosing files to send |
| Notifications, foreground service | Background receiving, hosting and Catch with visible ongoing notifications and a "Photo received" alert |
| Display over other apps | **Recommended for Catch:** lets AirThrow launch itself when a caught photo arrives, and shows the animated full-screen caught photo over the home screen or other apps if the launch is blocked |
| Run at startup (optional) | Restart the background listener/host after reboot |

## Verify the download

```sh
# Linux
sha256sum AirThrow-v0.1.4.apk
# macOS
shasum -a 256 AirThrow-v0.1.4.apk
# Windows (PowerShell)
Get-FileHash .\AirThrow-v0.1.4.apk -Algorithm SHA256
```

Expected: `c457c22d9e9fef87f00b58641b77d059cfcd0f072d75bdb465a762efd8b6df34`

Release checksums for all assets are in [`SHA256SUMS.txt`](SHA256SUMS.txt). The APK is signed with the standard Android debug key (APK Signature Scheme v2 verified), package `com.airthrow.app`, version 0.1.4.

### Why "unknown app" / Play Protect warnings?

This APK is built directly from the source in this repository with Gradle's debug signing configuration, so Android treats it as an app from outside the Play Store. That is expected for a sideloaded debug build. If you rebuild the app yourself, your own debug key is used — uninstall the old copy first if Android reports a signature mismatch.

## Build from source

Requirements: Node.js 22+, JDK 17, Android SDK platform 35 + build-tools (set `ANDROID_HOME` or create `apps/android/local.properties` with `sdk.dir=/path/to/android-sdk`).

```sh
npm install
npm run build                      # bundles the shared AirThrow interface into ./dist

cd apps/android
./gradlew :app:testDebugUnitTest   # JVM tests for the phone signaling host + Ed25519 verify
./gradlew :app:assembleDebug       # builds the APK and embeds ./dist
```

Output: `apps/android/app/build/outputs/apk/debug/app-debug.apk` (42 MB, debug-signed).

The Android host signaling server is implemented in `apps/android/app/src/main/java/com/airthrow/app/SignalingHost.kt` (a dependency-free RFC 6455 WebSocket server on port 5173 with an ephemeral-port fallback) and replicates the desktop `packages/protocol/server.mjs` protocol, including Ed25519 hello verification via EdDSA-Java.

## Repository layout

| Path | What it is |
|---|---|
| `apk/AirThrow-v0.1.4.apk` | The prebuilt APK (same file attached to the GitHub Release) |
| `apps/android/` | Native Android app — Kotlin, phone signaling host, foreground services, QR scan, gallery, Keystore, MediaStore, NSD, MediaPipe Catch |
| `apps/desktop/` | Shared React interface + Electron desktop host (tray, native dialogs, embedded server) |
| `packages/protocol/` | Local WebSocket signaling, pairing identity, LAN host server |
| `public/` | MediaPipe hand-landmark model + WASM, fonts, third-party license texts |
| `docs/` | [Architecture](docs/ARCHITECTURE.md), [platform limitations](docs/PLATFORM_LIMITATIONS.md), [testing](docs/TESTING.md), screenshots, QR code |

## Known limitations

- **Debug-signed sideload build** — not published on Google Play; Android shows the usual unknown-source / Play Protect warnings.
- **Same network only** — devices must reach each other on the same Wi-Fi/hotspot; no TURN relay and no cross-network transfer. Guest Wi-Fi, VPNs and routers with AP/client isolation block local traffic.
- **Host must stay running** — either the host phone (with its foreground notifications) or the desktop app. Swiping AirThrow from recents does not stop host/Catch on Android, but force-stop or aggressive OEM battery savers can. Set battery to Unrestricted for reliable background Catch.
- **Hardware testing pending** — this release's JVM host-signaling/Ed25519 tests, protocol relay tests and 24 Playwright UI/transfer tests pass; the APK builds cleanly. No physical Android device was connected in the build environment, so real phone-to-phone WebRTC over routers, background camera after swipe-away, automatic app launch / overlay display of the caught photo, and OEM battery behavior still need on-device verification. See [docs/PLATFORM_LIMITATIONS.md](docs/PLATFORM_LIMITATIONS.md) and [docs/TESTING.md](docs/TESTING.md).
- **Desktop builds are unsigned** — macOS Gatekeeper / Windows SmartScreen warnings are expected.

## Related

- **Batchit** — browser-based file sharing and voice/video rooms (WebRTC + relayed-audio fallback): [Gokul369Raj/airthrow](https://github.com/Gokul369Raj/airthrow) · live at [airthrow-chi.vercel.app](https://airthrow-chi.vercel.app)

## License

AirThrow's own code is released under the [MIT License](LICENSE). Third-party components and bundled assets remain under their original licenses — see [NOTICE.md](NOTICE.md) and [`public/licenses/`](public/licenses/).
