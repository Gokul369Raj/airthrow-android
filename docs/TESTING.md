# Testing checklist

## Verified on the development Mac

- [x] React/Vite production build.
- [x] Electron launch, packaged macOS app launch and hide into tray.
- [x] Windows x64 unpacked build.
- [x] Installed desktop pairs through a separate local signaling host.
- [x] Real automatic file transfer to a hidden desktop receiver, with exact saved bytes and duplicate-name handling.
- [x] Pairing with matching code, persistence after browser reload and online/offline status.
- [x] WebRTC file exchange in both directions between independent Chrome sessions.
- [x] Small PNG, non-English filename with spaces, 16 MiB file and multiple-file request.
- [x] SHA-256 equality of received bytes.
- [x] Receiver rejection, sender cancellation, retry and peer disconnection.
- [x] Gesture confirmation, release once and tracking-loss logic.
- [x] MediaPipe initialized on synthetic camera input; stop disables preview.
- [x] 375px mobile viewport, landscape, desktop and dark mode rendering.
- [x] Android debug APK compilation.

Version 0.1.2 adds tests for the gallery UI, grab/catch handoff and Android launch flow. 23 automated tests passed. Android SDK and Gradle were installed, and the Android debug APK compiled successfully. No physical Android device was connected. The ARM64 API 35 emulator was installed and configured but did not start: it required approximately 7.37 GB free for userdata while only 6.38 GB was available. The temporary emulator image was removed after the attempt, leaving the Android SDK installed.

## Required hardware checks

- [ ] Android phone-to-phone hosting and pairing over physical Wi-Fi or hotspot (Host button, QR scan, manual address + code).
- [ ] Phone-host WebRTC photo transfer in both directions, including same-network mDNS/ICE behavior across routers.
- [ ] Android Catch + phone host remain active after swiping AirThrow from recents; gesture catch, manual catch, notification actions and reopen restore; verify on stock Android and aggressive OEM battery modes.
- [ ] Mac to Android and Android to Mac over physical Wi-Fi.
- [ ] Android screen-off reception, foreground service, notifications and automatic receiving.
- [ ] Android scanner, camera permissions, share intent and native downloads.
- [ ] Android real-device photo gallery: 480px thumbnail rendering and caching, permission request flow, date grouping and scrolling in light and dark themes.
- [ ] Android 15 edge-to-edge insets, status/navigation bar color changes while the gallery or grab overlay is open, and hardware Back closing menu, gallery and grab overlays before backgrounding.
- [ ] Real pinch, movement and release onto a visible target.
- [ ] Windows launch, camera, startup, tray and transfer interoperability.
- [ ] Router isolation, interrupted large files, insufficient storage and duplicate filenames across platforms.
- [ ] mDNS rediscovery on physical devices.
- [ ] Production security and distribution signing.

## v0.1.2 validation

23 automated tests passed in the desktop/browser environment.

- Whole-hand open-to-fist grab and fist-to-open catch state tests.
- First-valid receiver, replay protection and expiry tests, plus manual Catch from a pending-offer banner without Catch mode.
- Actual end-to-end grab/catch control and original-byte file transfer between isolated browsers using accessible Grab/Catch controls; synthetic camera initialization exercised separately.
- Android WebView user-agent check with MediaPipe CPU delegate and playable camera preview, plus WebView media autoplay permission and runtime camera prompt for native Catch service.
- Android launch opens the built-in photo gallery (MediaStore thumbnails); tapping a thumbnail opens the minimal Grab overlay without any Share step.
- Gallery date grouping tests cover Today/Yesterday/locale-formatted dates, seconds or milliseconds timestamps and photo counts.
- Android native gallery Playwright tests check the Gallery app bar and subtitle, date groups, lazy/async `thumbUrl` image loading, overflow menu (Refresh, Use system picker), refresh, the `setFullscreen` native chrome bridge, and `airthrowHandleBack` closing the menu first and then the gallery. They also cover the permission state, requesting access, the 32-tile shimmer skeleton, and loading the ready grid with native thumbnail URLs.
- Gallery shared photo opens the minimal Android Grab overlay: only the photo and palm instruction are visible, the camera preview is hidden yet reaches readyState 4, and holding the photo fires the manual grab fallback.
- Picking a photo inside the app on Android also opens the minimal Grab overlay automatically, and the APK registers an image VIEW intent so **Open with AirThrow** opens the same screen.
- APK compilation includes CameraX, MediaPipe native hand detection, camera foreground-service permissions, the Grab photo launcher shortcut and notification action, and optional home-screen overlay controller.
- Android physical camera recognition, background foreground-service behavior, home-screen overlay, real WebView thumbnail rendering/caching, Android 15 edge-to-edge inset and bar-color transitions, and hardware Back still need on-device verification because no Android hardware is connected.

## v0.1.3 validation

- **5 JVM unit tests passed** (`./gradlew :app:testDebugUnitTest`, `SignalingHostTest`): local/private address rules, raw JSON slice extraction, Ed25519 hello verification using a signature generated by `@noble/curves` (the renderer's library), full pairing flow (hello → invite → join → verify → confirm → paired → devices) with real RFC 6455 WebSocket clients over loopback, verbatim signed signal relay verification, decline, reject invalid hello and untrusted signal injection, and trust removal.
- **23 Playwright tests passed** against the updated renderer: transfer/pairing/exact-bytes/reconnect/16 MiB/multi-file/decline/retry/cancel/responsive/dark/grab-catch/manual-catch, handoff state machine, gesture/gallery logic, installed Electron desktop background transfer and remote signaling host.
- **Android debug APK built** (`versionCode 4`, `versionName 0.1.3`, package `com.airthrow.app`, 42 MB, APK Signature Scheme v2 verified with the debug key). Manifest inspection confirms `stopWithTask=false` on `AirThrowService` and `CatchCameraService`, camera/connectedDevice foreground service types, and the new renderer bundle (v0.1.3) embedded.
- **Electron desktop artifacts rebuilt** (macOS arm64 `dir`, Windows x64 `dir`) with version 0.1.3 and the updated renderer, then zipped for the release.
- **Not verified on hardware:** no physical Android device was connected (`adb devices` empty) and no emulator image was installed, so real phone-to-phone WebRTC/ICE (including mDNS candidates on routers/hotspots), camera gesture recognition, sticky background behavior after recents swipe, OEM battery management, QR scanning and Android 15 insets still require on-device testing. The phone-host server protocol is verified on JVM with standard WebSocket clients and noble-generated Ed25519 signatures.

## v0.1.4 validation

- **24 Playwright tests passed** against the updated renderer, including a new test for the Catch camera animation (open palm → animated fist phase), the Catch panel's auto-open permission control, the full-screen animated `Caught!` arrival view triggered through `window.airthrowOpenArrival`, and pending-arrival clearing on close.
- **5 JVM unit tests passed** (`./gradlew :app:testDebugUnitTest`, `SignalingHostTest`).
- **Android debug APK built** (`versionCode 5`, `versionName 0.1.4`, package `com.airthrow.app`, APK Signature Scheme v2 verified with the debug key). Inspected manifest: `stopWithTask=false` on both `AirThrowService` and `CatchCameraService`, camera/connectedDevice foreground service types, embedded `index-Dcgad45Z.js` (v0.1.4).
- **Electron desktop artifacts rebuilt** (macOS arm64 `dir` with `CFBundleShortVersionString 0.1.4`, Windows x64 `dir`) with the updated renderer (`index-Dcgad45Z.js`), then zipped for the release.
- **Not verified on hardware:** no physical Android device or emulator was available. Real-device auto-launch from background (with and without "Display over other apps"), overlay rendering/animations over other apps and lock screen, high-priority notification tap into `OPEN_ARRIVAL`, gesture animation playback, phone-to-phone WebRTC and OEM battery behavior still need on-device testing. `CaughtPhotoOverlay`/`MainActivity` changes compile against API 35 and pass APK signature/manifest inspection, but no Android UI instrumentation test ran locally.
