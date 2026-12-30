# Notices and third-party licenses

AirThrow's own source code in this repository is released under the MIT License (see [LICENSE](LICENSE)).

This project bundles and depends on third-party software that remains under its own license:

| Component | License |
|---|---|
| Electron, React, React DOM, Vite, ws, node-qrcode, @noble/curves, @noble/hashes, bonjour-service | MIT |
| MediaPipe Tasks Vision, AndroidX, ZXing Android Embedded, OkHttp, Kotlin | Apache-2.0 |
| EdDSA-Java (`net.i2p.crypto:eddsa`, used for on-phone Ed25519 hello verification) | CC0 1.0 Universal |
| Lucide icons | ISC |
| Space Grotesk font | SIL Open Font License 1.1 |

- License texts are kept under [`public/licenses/`](public/licenses/).
- The bundled hand-landmark task file (`public/models/hand_landmarker.task`) and the MediaPipe WebAssembly runtime (`public/wasm/`) come from the official MediaPipe model bucket and are included so gesture tracking runs fully on-device.
- The release APK additionally contains the Android libraries listed in `apps/android/app/build.gradle.kts` (including EdDSA-Java, CC0 1.0 Universal), packaged according to their original licenses. JUnit and org.json are test-only dependencies and are not shipped in the APK.
- AirThrow is an independent implementation. PairDrop source code is not imported or bundled.

If you redistribute a build of AirThrow, keep these notices and the license texts with it.
