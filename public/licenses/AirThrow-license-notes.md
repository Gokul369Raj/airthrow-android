# License notes

AirThrow follows the independent implementation approach. PairDrop source was inspected for architecture and remains in its research clone, with its GPL-3.0 license. No PairDrop implementation code is imported or bundled into AirThrow.

Actual dependencies include Electron, React, Vite, ws, node-qrcode, noble-curves, noble-hashes and bonjour-service (MIT); MediaPipe Tasks Vision, AndroidX, ZXing Android Embedded, OkHttp and Kotlin tooling (Apache-2.0); Lucide icons (ISC); Space Grotesk (SIL Open Font License 1.1).

The hand landmark task asset is from the official MediaPipe model bucket. Verify the model card and distribution terms before publishing the app. The model and its WebAssembly engine are bundled for local testing.

Dependency licenses are retained in their original distributions. Bundled frontend license texts and the MediaPipe notice are also copied to public/licenses for the app artifacts. AirThrow's own independent source has not been assigned a public distribution license. Public release requires preserving applicable notices and reviewing the final dependency and asset inventory.
