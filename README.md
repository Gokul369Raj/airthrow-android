<div align="center">

<img src="apps/desktop/electron/assets/icon.png" width="96" alt="AirThrow icon" />

# AirThrow for Android

**Ready, set, throw.** Share files between your phone and computer over your own Wi-Fi — with hand-gesture throw, gallery quick-grab and Catch photo. No account, no cloud, no upload.

[![Download APK](https://img.shields.io/badge/Download%20APK-v0.1.2-111111?style=for-the-badge&logo=android&logoColor=white)](https://github.com/Gokul369Raj/airthrow-android/releases/latest/download/AirThrow-v0.1.2.apk)
[![Android 10+](https://img.shields.io/badge/Android-10%2B%20%C2%B7%20API%2029-3ddc84?style=for-the-badge&logo=android&logoColor=white)](#download--install)
[![License MIT](https://img.shields.io/badge/License-MIT-f8df4e?style=for-the-badge)](LICENSE)

</div>

## Download & install

| | |
|---|---|
| **APK** | [**AirThrow-v0.1.2.apk**](https://github.com/Gokul369Raj/airthrow-android/releases/latest/download/AirThrow-v0.1.2.apk) · 42 MB |
| **Version** | 0.1.2 (versionCode 3) · package `com.airthrow.app` |
| **Requires** | Android 10 or newer (API 29+) |
| **All releases** | [github.com/Gokul369Raj/airthrow-android/releases](https://github.com/Gokul369Raj/airthrow-android/releases) |
| **SHA-256** | `308b9515f5187a047d05537da79d3d062cc0bba4522d7295de0f74da93e4f174` |

<p align="center">
  <img src="docs/apk-qr.png" width="196" alt="QR code — scan to download AirThrow-v0.1.2.apk" />
  <br />
  <sub>Scan with your phone camera to download the APK directly</sub>
</p>

### Install steps (Android phone)

1. **Download the APK** on your phone: tap the download link above, or scan the QR code with your camera and open the link in Chrome. The file `AirThrow-v0.1.2.apk` is saved to **Downloads**.
2. **Open it** from Downloads / your notification shade. If Chrome says *"Files from Chrome can't install unknown apps"*, tap **Settings → Allow from this source**, then go back and tap **Install**.
3. **Play Protect may warn** (*"Unsafe app blocked"* / *"App scan recommended"*) because this is a debug-signed build, not a Play Store release. Tap **More details → Install anyway** (or **Install without scanning**).
4. **Open AirThrow**, allow **Camera** (for hand gestures / QR scanning) and **Photos** (for the gallery) when asked. You can skip optional permissions.

## Screenshots

<p align="center">
  <img src="docs/screenshots/app-mobile.png" width="300" alt="AirThrow app on a phone" />
  &nbsp;&nbsp;
  <img src="docs/screenshots/desktop-host.png" width="760" alt="AirThrow desktop host" />
</p>

<p align="center"><em>The same AirThrow interface inside the Android app (left) and on the desktop host (right).</em></p>

## What is AirThrow?

AirThrow is a local-network file-sharing app for Android, macOS and Windows. Devices on the same Wi-Fi or hotspot pair once, then transfer files directly over an encrypted WebRTC data channel — files never go to a server or the internet.

- **Direct transfer** — pick files, pick a paired device, hit Send. SHA-256 integrity, progress, retry and cancel.
- **Gesture throw (desktop host)** — pinch thumb and index finger, drag the tracked file card over a device, open your fingers to throw.
- **Gallery quick-grab (Android)** — your recent photos appear in the app's gallery. Tap a photo to open the full-screen **Grab** screen, show an **open palm**, then **close your fist** to pick it up (or hold the photo for half a second to grab it manually).
- **Catch photo (Android)** — enable **Catch a photo** on the receiving phone; the front camera watches for a **fist → open palm** and claims the thrown photo, with a "Photo waiting to be caught" banner + manual Catch button as fallback.
- **Background receiving** — a visible foreground service keeps Android listening, even after reboot if enabled, and can show the caught photo over the home screen.
- **Pair once** — identities are stored in Android Keystore; paired devices reconnect when they return to the network.

## How it works

AirThrow needs **one host** on the local network and the **Android app as a client**. The phone does not host a session by itself.

```
  Android phone  ──┐
                   ├──  same Wi-Fi / hotspot  ──►  direct WebRTC transfer
  Desktop host   ──┘   (TLS identity + pairing)
```

1. **Start a host on a computer** on the same Wi-Fi. Download the companion desktop host from [Releases](https://github.com/Gokul369Raj/airthrow-android/releases/latest):
   - **macOS (Apple Silicon)**: [`AirThrow-mac-arm64.zip`](https://github.com/Gokul369Raj/airthrow-android/releases/latest/download/AirThrow-mac-arm64.zip) — unzip and open `AirThrow.app`. It is unsigned, so right-click → **Open** on first launch.
   - **Windows (x64)**: [`AirThrow-windows-x64.zip`](https://github.com/Gokul369Raj/airthrow-android/releases/latest/download/AirThrow-windows-x64.zip) — unzip, keep the whole folder and run `AirThrow.exe`. If SmartScreen appears, choose **More info → Run anyway**.
   - Or run it from source: `npm install && npm run build && npm run desktop` (see [Build from source](#build-from-source)).
2. On the desktop host click **Connect a device** — it shows a QR code and a temporary code.
3. On your phone open **AirThrow**, tap **Scan QR** (or type the desktop address, e.g. `192.168.1.20:5173`, and tap **Connect**).
4. Check that the **verification number** matches on both screens and confirm. The devices are now paired.
5. **Send a file** from the desktop (Choose files → pick the phone → Send), or from Android (tap a photo in Gallery → Grab screen → open palm / close fist; or pick files). To catch a photo, turn on **Catch a photo** on the receiving phone first and allow camera access.

Both devices must be on the **same Wi-Fi/hotspot**. Guest Wi-Fi, VPNs and routers with AP/client isolation block local device traffic. The desktop app must stay running (it can live in the tray).

## Permissions

| Permission | Why |
|---|---|
| Internet / network state | Local Wi-Fi connection to the host; no remote servers |
| Camera | Hand-gesture tracking (on-device MediaPipe) and QR pairing |
| Photos / media | In-app gallery and choosing files to send |
| Notifications, foreground service | Background receiving and transfer progress |
| Display over other apps (optional) | Show the caught photo over the home screen |
| Run at startup (optional) | Restart the background listener after reboot |

## Verify the download

```sh
# Linux
sha256sum AirThrow-v0.1.2.apk
# macOS
shasum -a 256 AirThrow-v0.1.2.apk
# Windows (PowerShell)
Get-FileHash .\AirThrow-v0.1.2.apk -Algorithm SHA256
```

Expected: `308b9515f5187a047d05537da79d3d062cc0bba4522d7295de0f74da93e4f174`

Release checksums for all assets are in [`SHA256SUMS.txt`](SHA256SUMS.txt). The APK is signed with the standard Android debug key (APK Signature Scheme v2 verified), package `com.airthrow.app`, version 0.1.2.

### Why "unknown app" / Play Protect warnings?

This APK is built directly from the source in this repository with Gradle's debug signing configuration, so Android treats it as an app from outside the Play Store. That is expected for a sideloaded debug build. If you rebuild the app yourself, your own debug key is used — uninstall the old copy first if Android reports a signature mismatch.

## Build from source

Requirements: Node.js 22+, JDK 17, Android SDK platform 35 + build-tools (set `ANDROID_HOME` or create `apps/android/local.properties` with `sdk.dir=/path/to/android-sdk`).

```sh
npm install
npm run build                      # bundles the shared AirThrow interface into ./dist

cd apps/android
./gradlew :app:assembleDebug       # builds the APK and embeds ./dist
```

Output: `apps/android/app/build/outputs/apk/debug/app-debug.apk` (42 MB, debug-signed).

## Repository layout

| Path | What it is |
|---|---|
| `apk/AirThrow-v0.1.2.apk` | The prebuilt APK (same file attached to the GitHub Release) |
| `apps/android/` | Native Android app — Kotlin, foreground service, QR scan, gallery, Keystore, MediaStore |
| `apps/desktop/` | Shared React interface + Electron desktop host (tray, native dialogs, embedded server) |
| `packages/protocol/` | Local WebSocket signaling, pairing identity, LAN host server |
| `public/` | MediaPipe hand-landmark model + WASM, fonts, third-party license texts |
| `docs/` | [Architecture](docs/ARCHITECTURE.md), [platform limitations](docs/PLATFORM_LIMITATIONS.md), screenshots, QR code |

## Known limitations

- **Debug-signed sideload build** — not published on Google Play; Android shows the usual unknown-source / Play Protect warnings.
- **Same network only** — devices must reach each other on the same Wi-Fi/hotspot; no TURN relay.
- **Host required** — the Android app connects to a desktop host; it cannot host a session by itself.
- **Hardware testing** — the app compiles and packages cleanly; real-device background receiving, camera gestures and QR scanning can behave differently across manufacturers. See [docs/PLATFORM_LIMITATIONS.md](docs/PLATFORM_LIMITATIONS.md).
- **Desktop builds are unsigned** — macOS Gatekeeper / Windows SmartScreen warnings are expected.

## Related

- **Batchit** — browser-based file sharing and voice/video rooms (WebRTC + relayed-audio fallback): [Gokul369Raj/airthrow](https://github.com/Gokul369Raj/airthrow) · live at [airthrow-chi.vercel.app](https://airthrow-chi.vercel.app)

## License

AirThrow's own code is released under the [MIT License](LICENSE). Third-party components and bundled assets remain under their original licenses — see [NOTICE.md](NOTICE.md) and [`public/licenses/`](public/licenses/).
