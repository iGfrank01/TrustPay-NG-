/** Pure sign/verify helpers, shared between session.ts (Server Components /
 *  Actions) and middleware.ts (Edge runtime — hence Web Crypto, not Node's
 *  `crypto` module, so this works identically in both). */

export const SESSION_COOKIE = "tp_session";

const encoder = new TextEncoder();

function getKey(): Promise<CryptoKey> {
  const secret = process.env.AUTH_SECRET || "dev-insecure-secret-change-me";
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function fromHex(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export async function signSession(userId: string): Promise<string> {
  const key = await getKey();
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(userId));
  return `${userId}.${toHex(signature)}`;
}

export async function verifySession(token: string): Promise<string | null> {
  const [userId, signatureHex] = token.split(".");
  if (!userId || !signatureHex) return null;

  const key = await getKey();
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    fromHex(signatureHex) as BufferSource,
    encoder.encode(userId)
  );

  return valid ? userId : null;
}
