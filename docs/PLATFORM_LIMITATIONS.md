# Platform limitations

- macOS: Electron launch, tray hide and real automatic file transfer with receiver window hidden were verified. Physical hand tracking, operating system startup and global keyboard shortcut require manual tests.
- Windows: an unsigned unpacked x64 app was built. Windows runtime, installer, tray and startup need Windows hardware.
- Android: Kotlin app compiles into a v0.1.4 debug APK; JVM unit tests cover the phone signaling host, WebSocket handshake/frames, Ed25519 hello verification against a noble-generated vector, invite/join/confirm pairing and verbatim signed signal relay. The Android emulator startup was blocked by insufficient disk space; no physical device was available. Phone host mode, sticky foreground services, NSD, QR, file chooser, share intent, local camera, Keystore and MediaStore integration are implemented. Real-device background behavior after swipe-away, automatic app launch / overlay display of the caught photo, phone-to-phone WebRTC over routers, camera and QR still need hardware verification.
- Browser: tested on Chrome. LAN HTTP camera access is restricted by browser security rules. Browser receiving buffers up to 512 MiB.

## Background

Devices can be paired once and receive files while the interface is closed. Desktop defaults to tray. Android runs visible foreground services for signaling/hosting and Catch, with `stopWithTask="false"` and sticky restart, so swiping AirThrow from recents keeps camera gesture detection, the signaling listener and a phone host server running behind the ongoing notifications. The OS can still force-stop or reclaim the process. Aggressive OEM battery savers (MIUI, One UI, ColorOS, OriginOS, etc.) may need AirThrow set to **Battery → Unrestricted**; users should verify on their device. Automatic receiving is a one-time opt-in restricted to paired peers.

A force-stopped app, fully quit desktop or explicitly stopped background service cannot receive. In the Android Catch panel, tapping **Stop catch mode** (or the notification **Stop camera** / **Stop AirThrow**) is an explicit stop that clears the saved Catch flag; swiping from recents is not. Source camera tracking begins in visible Quick Throw after explicit share or picker selection. For video-style receiving, the user starts the dedicated Catch foreground camera while AirThrow is visible, then may go home or swipe the task away. Android restricts silently starting camera services from the background, so a reboot or process force-stop requires reopening AirThrow (or a system sticky restart) rather than auto-starting the camera at boot. Catch behavior after swipe-away, process recreation and automatic photo display need physical Android verification. Background activity launches are subject to Android 10+ rules: AirThrow requests **Display over other apps** so it can bring the photo view to the foreground automatically; if an OEM blocks the launch, the full-screen overlay plus high-priority notification remain. Permissions persist unless revoked or auto-reset by the OS.

## Other constraints

- One signaling host must remain running on the same LAN: either an Android phone in **Host** mode or the desktop app. No cloud relay or external signaling.
- Android NSD / desktop mDNS rediscovery requires a saved host identifier and is unverified on physical hardware (and may be blocked on some hotspots/routers). The QR/LAN address fallback works; the host's LAN IP must match the QR.
- No cross-network transfer or pause/resume. Retry starts over.
- Desktop shortcut opens a picker. Android Gallery Share → AirThrow opens a compact Quick Throw screen and copies the explicitly shared URI into private cache for chunked sending. Android does not provide another app’s current Gallery selection simply because that item is tapped.
- Native identities use protected platform storage; browser fallback uses localStorage. LAN HTTP and initial pairing need production security review and TLS.
- Android and desktop artifacts are development builds; distribution signing requires additional setup.
