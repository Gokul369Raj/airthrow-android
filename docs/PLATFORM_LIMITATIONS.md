# Platform limitations

- macOS: Electron launch, tray hide and real automatic file transfer with receiver window hidden were verified. Physical hand tracking, operating system startup and global keyboard shortcut require manual tests.
- Windows: an unsigned unpacked x64 app was built. Windows runtime, installer, tray and startup need Windows hardware.
- Android: Kotlin app compiles into a debug APK. The Android emulator startup was blocked by insufficient disk space; no physical device was available. Foreground service, QR, file chooser, share intent, local camera, Keystore and MediaStore integration are implemented. Real-device background behavior, WebRTC, camera and QR still need hardware verification.
- Browser: tested on Chrome. LAN HTTP camera access is restricted by browser security rules. Browser receiving buffers up to 512 MiB.

## Background

Devices can be paired once and receive files while the interface is closed. Desktop defaults to tray. Android runs a visible foreground service which the OS may suspend or terminate. Automatic receiving is a one-time opt-in restricted to paired peers.

A force-stopped app, fully quit desktop or stopped background service cannot receive. Source camera tracking begins in visible Quick Throw after explicit share or picker selection. For video-style receiving, the user starts the dedicated Catch foreground camera while AirThrow is visible, then may go to the home screen. Android restricts silently starting camera services from the background. Catch behavior and optional image overlay need physical Android verification. Permissions persist unless revoked or auto-reset by the OS.

## Other constraints

- One desktop signaling host must remain running on the same LAN. No cloud relay or external signaling.
- mDNS rediscovery requires a saved host identifier and is unverified on physical hardware. Manual address fallback works.
- No cross-network transfer or pause/resume. Retry starts over.
- Desktop shortcut opens a picker. Android Gallery Share → AirThrow opens a compact Quick Throw screen and copies the explicitly shared URI into private cache for chunked sending. Android does not provide another app’s current Gallery selection simply because that item is tapped.
- Native identities use protected platform storage; browser fallback uses localStorage. LAN HTTP and initial pairing need production security review and TLS.
- Android and desktop artifacts are development builds; distribution signing requires additional setup.
