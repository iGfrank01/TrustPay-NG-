import "server-only";
import crypto from "crypto";
import { generateDeliveryOtp } from "./otp";

/**
 * Dual-representation helper for short-lived secrets that must both (a) be
 * verified safely (deliveryOtp, buyerToken) and (b) still be re-displayed to
 * their rightful owner, or embedded in a link sent from a later, separate
 * request (e.g. the funding webhook). A one-way sha256 digest covers (a); a
 * symmetric AES-256-GCM ciphertext — never plaintext at rest — covers (b).
 * Reuses AUTH_SECRET (already required for session-cookie signing) so this
 * introduces no new env var.
 */

// A missing AUTH_SECRET in production must never silently fall back to a
// value that is sitting in plain sight in this file's own source history —
// that would make every buyerToken/deliveryOtp ciphertext (and every signed
// session cookie, see session-core.ts) decryptable/forgeable by anyone who
// has read this repo. Refuse to start instead.
if (!process.env.AUTH_SECRET) {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "AUTH_SECRET is not set. Refusing to start in production with an insecure, publicly-known fallback encryption key."
    );
  }
  console.warn(
    "[security] AUTH_SECRET is not set — using an insecure development-only fallback key. Set AUTH_SECRET before deploying."
  );
}

const ENCRYPTION_KEY = crypto
  .createHash("sha256")
  .update(process.env.AUTH_SECRET || "dev-insecure-secret-change-me")
  .digest();

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;

export function hashSecret(raw: string): string {
  return crypto.createHash("sha256").update(raw, "utf8").digest("hex");
}

/** Constant-time comparison of a raw secret against its stored sha256 hash. */
export function secretMatches(raw: string | null | undefined, hash: string | null | undefined): boolean {
  if (!raw || !hash) return false;
  const candidate = hashSecret(raw);
  const a = Buffer.from(candidate, "hex");
  const b = Buffer.from(hash, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function encryptSecret(raw: string): string {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, ENCRYPTION_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(raw, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("base64")}.${authTag.toString("base64")}.${encrypted.toString("base64")}`;
}

/** Returns the raw secret, or null if the ciphertext is missing/malformed/tampered. */
export function decryptSecret(encoded: string | null | undefined): string | null {
  if (!encoded) return null;
  const parts = encoded.split(".");
  if (parts.length !== 3) return null;
  try {
    const [ivB64, tagB64, dataB64] = parts;
    const decipher = crypto.createDecipheriv(ALGORITHM, ENCRYPTION_KEY, Buffer.from(ivB64, "base64"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, "base64")),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}

/** Wrong tries allowed against a stored OTP hash (signup, withdrawal, delivery)
 *  before it is voided and a fresh code must be issued. */
export const MAX_OTP_ATTEMPTS = 5;

export interface EncodedSecret {
  raw: string;
  hash: string;
  encrypted: string;
}

function randomToken(bytes: number): string {
  return crypto.randomBytes(bytes).toString("hex");
}

/** Generates a fresh 32-random-byte buyer identity token with both representations. */
export function generateBuyerToken(): EncodedSecret {
  const raw = randomToken(32);
  return { raw, hash: hashSecret(raw), encrypted: encryptSecret(raw) };
}

/** Generates a fresh 4-digit delivery OTP with both representations. */
export function generateDeliveryOtpSecret(): EncodedSecret {
  const raw = generateDeliveryOtp();
  return { raw, hash: hashSecret(raw), encrypted: encryptSecret(raw) };
}
