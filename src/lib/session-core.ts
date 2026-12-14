/** Pure sign/verify helpers, shared between session.ts (Server Components /
 *  Actions) and middleware.ts (Edge runtime — hence Web Crypto, not Node's
 *  `crypto` module, so this works identically in both). */

export const SESSION_COOKIE = "tp_session";

// Defense in depth: even a cookie that somehow survives or is replayed
// outside its own maxAge (see session.ts) is rejected once the token itself
// is this old — a stolen raw token value can't be valid forever.
const MAX_SESSION_AGE_MS = 1000 * 60 * 60 * 24 * 30; // 30 days, matches the cookie's maxAge

const encoder = new TextEncoder();

if (!process.env.AUTH_SECRET) {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "AUTH_SECRET is not set. Refusing to start in production with an insecure, publicly-known session-signing key."
    );
  }
  console.warn(
    "[security] AUTH_SECRET is not set — session cookies are signed with an insecure development-only fallback key."
  );
}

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

/** "full": a normal, usable session. "mfa_pending": password was correct but
 *  this admin has MFA enabled and has not yet entered a valid TOTP/recovery
 *  code — every protected route (getCurrentAdmin, getCurrentSeller) must
 *  treat this exactly like no session at all; only the dedicated MFA-verify
 *  step reads it, and only to learn which account is completing MFA. */
export type SessionPurpose = "full" | "mfa_pending";

export interface SessionPayload {
  userId: string;
  /** Must match the user's current User.sessionVersion for the session to
   *  still be considered live — bumping that column (password reset, admin
   *  suspend) instantly revokes every cookie issued before the bump, even
   *  though their signatures remain cryptographically valid. */
  sessionVersion: number;
  issuedAt: number;
  purpose: SessionPurpose;
}

// A pending-MFA token is a narrow, high-risk window (password already
// proven correct; only a second factor stands between this and a full
// session) — cap its own lifetime far below the normal 30-day session so it
// can't be sat on or replayed long after the login attempt that issued it.
const MAX_MFA_PENDING_AGE_MS = 1000 * 60 * 10; // 10 minutes

/** Signs `userId.sessionVersion.purpose.issuedAt` — every field is part of
 *  the signed payload, so none of them (including purpose) can be tampered
 *  with independently of the signature; a "mfa_pending" token can never be
 *  rewritten into a "full" one without the signing key. */
export async function signSession(
  userId: string,
  sessionVersion: number,
  purpose: SessionPurpose = "full"
): Promise<string> {
  const issuedAt = Date.now();
  const payload = `${userId}.${sessionVersion}.${purpose}.${issuedAt}`;
  const key = await getKey();
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return `${payload}.${toHex(signature)}`;
}

export async function verifySession(token: string): Promise<SessionPayload | null> {
  const parts = token.split(".");

  // Legacy 4-part tokens (userId.sessionVersion.issuedAt.sig), issued before
  // the MFA purpose field existed, verify the same way they always did and
  // are implicitly "full" — this is non-breaking for anyone already logged
  // in when this ships, and is safe precisely because "full" was the ONLY
  // thing a signed session could ever mean before MFA existed.
  if (parts.length === 4) {
    const [userId, sessionVersionRaw, issuedAtRaw, signatureHex] = parts;
    const sessionVersion = Number(sessionVersionRaw);
    const issuedAt = Number(issuedAtRaw);
    if (!userId || !signatureHex || !Number.isFinite(sessionVersion) || !Number.isFinite(issuedAt)) {
      return null;
    }
    if (Date.now() - issuedAt > MAX_SESSION_AGE_MS) return null;
    const key = await getKey();
    const payload = `${userId}.${sessionVersion}.${issuedAt}`;
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      fromHex(signatureHex) as BufferSource,
      encoder.encode(payload)
    );
    return valid ? { userId, sessionVersion, issuedAt, purpose: "full" } : null;
  }

  if (parts.length !== 5) return null;
  const [userId, sessionVersionRaw, purposeRaw, issuedAtRaw, signatureHex] = parts;
  const sessionVersion = Number(sessionVersionRaw);
  const issuedAt = Number(issuedAtRaw);
  if (
    !userId ||
    !signatureHex ||
    (purposeRaw !== "full" && purposeRaw !== "mfa_pending") ||
    !Number.isFinite(sessionVersion) ||
    !Number.isFinite(issuedAt)
  ) {
    return null;
  }
  const maxAge = purposeRaw === "mfa_pending" ? MAX_MFA_PENDING_AGE_MS : MAX_SESSION_AGE_MS;
  if (Date.now() - issuedAt > maxAge) return null;

  const key = await getKey();
  const payload = `${userId}.${sessionVersion}.${purposeRaw}.${issuedAt}`;
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    fromHex(signatureHex) as BufferSource,
    encoder.encode(payload)
  );

  return valid ? { userId, sessionVersion, issuedAt, purpose: purposeRaw } : null;
}
