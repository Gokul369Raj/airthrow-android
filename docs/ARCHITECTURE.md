# Architecture

| Component | Responsibility |
|---|---|
| `apps/desktop/src/main.jsx` | Responsive interface, pairing, settings, camera and manual send |
| `apps/desktop/src/transfer.js` | WebRTC negotiation, approval, backpressure, integrity, cancellation and retry |
| `apps/desktop/src/gesture.js` | Local MediaPipe landmarker and filtered pinch/release state |
| `packages/protocol/server.mjs` | Local WebSocket signaling, presence and temporary invitations |
| `packages/protocol/identity.mjs` | Ed25519 challenge signatures and peer identity |
| `packages/protocol/host.mjs` | Local HTTP assets and LAN endpoints |
| `apps/desktop/electron` | Tray, native picker, notifications, startup, secure storage and disk I/O |
| `apps/android/app/.../SignalingHost.kt` | On-phone RFC 6455 WebSocket signaling host (`/signal`) + Ed25519 hello verification (EdDSA-Java, CC0) |
| `apps/android` | Native Kotlin foreground services, packaged renderer, native signaling socket/client, phone host mode, NSD, QR, shares, MediaStore and Keystore |

## Pairing and signaling

Each installation generates an Ed25519 identity. Electron safeStorage protects its desktop key when available; Android encrypts its identity with an Android Keystore AES-GCM key. The browser client uses localStorage. The signaling server sends a challenge; clients sign the challenge, device metadata and remembered peers (`JSON.stringify({challenge,name,platform,trusted})`). The server verifies against the public key.

Either a **phone** or the desktop app can host signaling:

- **Android phone host:** the top-bar **Host** button starts `SignalingHost` on TCP port 5173 (ephemeral fallback if busy), bound to the LAN and rejecting non-local source addresses. The bundled WebView connects to the host through `http://127.0.0.1:<port>`, while the pairing QR and address field advertise `http://<lan-ip>:<port>`. The host generates and persists a separate `ownHostId` UUID for discovery and advertises `_airthrow._tcp.` through Android NSD (`AirThrow <id8>`, TXT `id=<uuid>`). The server implements the same `/signal` protocol as `packages/protocol/server.mjs`, including invite/join throttles, 3-minute invitations, 2-minute pending confirmations, mutual trust updates, a 100-client cap and 64 KiB max payload. For `signal` relay it forwards the sender's raw `data` JSON slice (plus nonce/signature), so receiver-side Ed25519 verification over `{target,data,nonce}` still matches key order.
- **Desktop host:** Electron embeds `packages/protocol/server.mjs` and advertises the same mDNS service name/TXT; its metadata exposes `hostId`, and the packaged UI is served from the same origin.

An invitation is a random 12-character hexadecimal token expiring after 3 minutes. The QR contains the LAN server address, temporary token and host discovery id. Both devices derive a matching 6-digit verification number from their public identifiers and invitation token, then confirm before persisting peers. Android's native WebSocket bridge forwards signaling frames to the shared renderer, which signs hellos and signals with the Keystore-backed identity. Both devices must be currently connected and mutually trusted to appear online.

SDP and ICE messages are signed and addressed to the intended peer. Receiver verifies the identity and signature. No public STUN or TURN is configured. Android NSD and desktop mDNS both advertise the host identifier; Android guest connections attempt rediscovery of the saved host id and update the origin if the address changed. Manual address entry works without discovery.

## Transfer protocol

A reliable ordered WebRTC DataChannel carries JSON metadata and binary file chunks. Approval happens before the bytes are sent unless users explicitly enable receiving from previously paired peers.

1. Sender sends an offer with bounded metadata.
2. Receiver opens destination sinks and sends accept.
3. Sender writes 64 KiB chunks with backpressure above 512 KiB buffered and a 1 MiB receiver-confirmed credit window.
4. Both peers incrementally compute SHA-256. Each file ends with digest and size confirmation.
5. Sender sends complete, receiver commits verified files and responds ack.
6. Cancellation or errors remove uncommitted files. Retry retains the source in the current session.

Desktop streams into exclusive temporary files under the selected save folder, then commits with collision-safe names. Android writes pending MediaStore Downloads entries and publishes them once verified. Browser fallback retains bounded data in memory. Native receive offers are limited to 10 GiB per request, browser fallback to 512 MiB, and requests to 100 files.

## Gesture

MediaPipe Hand Landmarker runs locally about 15 inference frames per second. The state machine normalizes thumb-index distance by palm size, requires four stable pinch frames and three open frames before release, applies smoothing, and tolerates three brief missing frames. Mirrored hand position maps to visible device targets. Valid release invokes the manual transfer engine.

## Background

Electron owns the local server. Closing its tray-enabled window keeps the renderer and transfer engine running, and stops the camera.

Android runs two visible foreground services with `android:stopWithTask="false"` and `START_STICKY`: `AirThrowService` (signaling listener/host) and `CatchCameraService` (CameraX + on-device MediaPipe fist→open-palm detection). Swiping the activity from recents destroys the Activity but does not stop either service: `onTaskRemoved` is a no-op, and the `AirThrowSession` singleton keeps the detached WebView alive with `RENDERER_PRIORITY_IMPORTANT` and a native OkHttp WebSocket, so signaling, handoff offers and WebRTC transfers continue. `AirThrowService.onDestroy` no longer tears down the runtime or Catch; only an explicit user stop (notification Stop actions, **Stop host**, or the Catch panel's X) clears the saved `catch_enabled` flag and stops services. Catch's sticky restart resumes the camera only when `catch_enabled` is true, and the renderer restores Catch UI/handoff state via `isCatchActive()` after process recreation. When a caught photo completes, the renderer shows a full-screen animated **Caught!** arrival view and calls the native `showCaughtPhoto(receiptId)` bridge. In the background, Kotlin stores `pending_arrival_id`, launches `MainActivity` with action `com.airthrow.app.OPEN_ARRIVAL` (allowed from the background when **Display over other apps** is granted; requested on first Catch start), posts a high-priority "Photo received" notification, and—if the activity still lacks focus after 900 ms—opens `CaughtPhotoOverlay.show()`. The overlay is a full-screen animated fist → open palm → thrown-photo view with **Open in AirThrow** / **Close** actions; tapping it starts the same `OPEN_ARRIVAL` intent. `MainActivity` forwards the receipt id to the renderer (`window.airthrowOpenArrival`) or queues it in `AirThrowSession` until `AirThrowAndroid.ready()`. The renderer's `GestureFx` camera animation (✊ / 🖐 + flying photo) appears beside the Catch status and on the Grab screen; the arrival overlay animates the photo in from the thrown direction. The OS can still force-stop or reclaim the process, and aggressive OEM battery savers may need AirThrow set to Unrestricted battery.

## Security boundary

WebRTC encrypts data with DTLS and signed signaling authenticates paired peer identities. HTTP and WebSocket endpoints reject non-local network source addresses; the Android host WebSocket server additionally caps clients at 100 and payloads at 64 KiB. The LAN browser host delivers HTML and cleartext WebSocket signaling by default; Android's renderer is bundled under the asset loader origin, but its host signaling is still cleartext over the local network. An active network attacker could disrupt signaling or initial pairing. Full TLS, authenticated host discovery, denial-of-service hardening and security review remain required for production.

## Video-style handoff

The video reference shows an open palm becoming a fist at the source device around 0–2 seconds, a staged handoff between people, then a fist opening near a destination phone around 7.5–8 seconds. A receiving animation appears around 8.5 seconds, followed by the original photo at approximately 10 seconds.

AirThrow implements that gesture as a signed, expiring invitation to nearby paired devices. A stable open-to-fist sequence stores a source-file snapshot and announces a bounded 45-second token. The target's camera independently detects a stable fist-to-open sequence and claims the token. Only the first trusted claimed peer obtains a WebRTC transfer. Receiver matches sender, token, declared name and size before treating the explicit catch as transfer approval. A token cannot be reused.

Android Catch mode uses a dedicated Kotlin foreground camera service with CameraX and native MediaPipe Hand Landmarker, separate from the existing WebView gesture camera. The user explicitly starts it while visible; a persistent notification and Android camera privacy indicator remain present while Catch mode runs. Native inference is enabled only while a single pending offer exists. On successful claim the real file is saved through existing MediaStore integrity checks. Android's application overlay shows an animated catching card while claiming, then an animated full-screen photo view on an unlocked home screen or over other apps; when overlay permission is unavailable, a high-priority notification and the in-app full-screen Caught view remain available. Desktop Catch runs the local renderer camera and can remain in tray after explicit activation.

The video reference is experiential guidance; no intermediate person or invisible file is physically tracked.
