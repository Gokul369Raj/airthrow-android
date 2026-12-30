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
| `apps/android` | Native Kotlin foreground service, packaged renderer, native socket, QR, shares, MediaStore and Keystore |

## Pairing and signaling

Each installation generates an Ed25519 identity. Electron safeStorage protects its desktop key when available; Android encrypts its identity with an Android Keystore AES-GCM key. The browser client uses localStorage. The signaling server sends a challenge; clients sign the challenge, device metadata and remembered peers. The server verifies against the public key.

An invitation is a random 12-character hexadecimal token expiring after 3 minutes. The QR contains the LAN server address and temporary token. Both devices derive a matching verification number from their public identifiers and invitation token, then confirm before persisting peers. Both devices must be currently connected and mutually trusted to appear online.

SDP and ICE messages are signed and addressed to the intended peer. Receiver verifies the identity and signature. No public STUN or TURN is configured. Desktop advertises its server identifier via mDNS. A second installed desktop may select that host or enter a private IP address; desktop and Android attempt rediscovery of saved host identities.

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

Electron owns the local server. Closing its tray-enabled window keeps the renderer and transfer engine running, and stops the camera. Android foreground service maintains the local renderer and WebSocket bridge independently of the visible activity and exposes a persistent Stop action. The OS can still suspend or terminate background work, especially on physical Android phones.

## Security boundary

WebRTC encrypts data with DTLS and signed signaling authenticates paired peer identities. HTTP and WebSocket endpoints reject non-local network source addresses. The LAN browser host delivers HTML and cleartext WebSocket signaling by default. An active network attacker could tamper with browser-delivered code or disrupt initial pairing. Native Android assets are bundled. Full TLS, authenticated host discovery, denial-of-service hardening and security review remain required for production.

## Video-style handoff

The video reference shows an open palm becoming a fist at the source device around 0–2 seconds, a staged handoff between people, then a fist opening near a destination phone around 7.5–8 seconds. A receiving animation appears around 8.5 seconds, followed by the original photo at approximately 10 seconds.

AirThrow implements that gesture as a signed, expiring invitation to nearby paired devices. A stable open-to-fist sequence stores a source-file snapshot and announces a bounded 45-second token. The target's camera independently detects a stable fist-to-open sequence and claims the token. Only the first trusted claimed peer obtains a WebRTC transfer. Receiver matches sender, token, declared name and size before treating the explicit catch as transfer approval. A token cannot be reused.

Android Catch mode uses a dedicated Kotlin foreground camera service with CameraX and native MediaPipe Hand Landmarker, separate from the existing WebView gesture camera. The user explicitly starts it while visible; a persistent notification and Android camera privacy indicator remain present while Catch mode runs. Native inference is enabled only while a single pending offer exists. On successful claim the real file is saved through existing MediaStore integrity checks. Optional Android application overlay shows progress and received image on an unlocked home screen. When overlay permission is unavailable, notification and in-app photo preview remain available. Desktop Catch runs the local renderer camera and can remain in tray after explicit activation.

The video reference is experiential guidance; no intermediate person or invisible file is physically tracked.
