/**
 * GhostNote E2E crypto helpers — browser Web Crypto API (SubtleCrypto).
 *
 * Threat model / design:
 *  - AES-GCM 256-bit key is generated on the CLIENT with crypto.getRandomValues.
 *  - The plaintext never leaves the browser; only base64(iv|ciphertext) is POSTed.
 *  - The raw key travels to the recipient ONLY via the URL fragment (#key=...),
 *    which browsers never send to the server and which most servers/proxies
 *    don't log. The server stores just an SHA-256 hash of the key for integrity.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

// ---------- base64 helpers ----------
function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---------- key generation / export ----------

/** Generate a fresh random AES-GCM 256-bit key (extractable so it can go in the URL hash). */
export async function generateKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, [
    "encrypt",
    "decrypt",
  ]);
}

/** Export a key as a base64 string (this is what goes into #key=...). */
export async function exportKeyB64(key: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey("raw", key);
  return bytesToBase64(new Uint8Array(raw));
}

/** Re-import a key from its base64 string (receiver side). */
export async function importKeyB64(b64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    base64ToBytes(b64) as BufferSource,
    { name: "AES-GCM", length: 256 },
    true,
    ["decrypt"]
  );
}

/** SHA-256 hex digest of the raw key bytes — safe to store server-side (integrity check only). */
export async function keyHashHex(key: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey("raw", key);
  const digest = await crypto.subtle.digest("SHA-256", raw);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// ---------- encrypt / decrypt ----------

/**
 * Encrypt plaintext. Returns payload as base64 of (12-byte IV || ciphertext).
 * AES-GCM needs a fresh random IV per message — prepending it is standard.
 */
export async function encryptMessage(
  plaintext: string,
  key: CryptoKey
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12)); // 96-bit GCM nonce
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    enc.encode(plaintext)
  );

  const ct = new Uint8Array(ciphertext);
  const payload = new Uint8Array(iv.length + ct.length);
  payload.set(iv, 0);
  payload.set(ct, iv.length);
  return bytesToBase64(payload);
}

/** Decrypt a base64 (iv||ciphertext) payload produced by encryptMessage. */
export async function decryptMessage(
  payloadB64: string,
  key: CryptoKey
): Promise<string> {
  const payload = base64ToBytes(payloadB64);
  const iv = payload.slice(0, 12);
  const ciphertext = payload.slice(12);

  const plainBuf = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    ciphertext as BufferSource
  );
  return dec.decode(plainBuf);
}

// ---------- URL building ----------

/** Build the share URL. The key lives in the fragment — invisible to the server. */
export function buildShareUrl(shortId: string, keyB64: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/r/${shortId}#key=${encodeURIComponent(keyB64)}`;
}
