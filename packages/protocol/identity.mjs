import { ed25519 } from "@noble/curves/ed25519.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
export function generateIdentity() {
  const key = ed25519.keygen();
  return {
    privateKey: bytesToHex(key.secretKey),
    id: bytesToHex(key.publicKey),
  };
}
export function sign(privateKey, message) {
  return bytesToHex(
    ed25519.sign(utf8ToBytes(JSON.stringify(message)), hexToBytes(privateKey)),
  );
}
export function verify(id, message, signature) {
  try {
    return ed25519.verify(
      hexToBytes(signature),
      utf8ToBytes(JSON.stringify(message)),
      hexToBytes(id),
    );
  } catch {
    return false;
  }
}
