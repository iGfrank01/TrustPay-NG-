import "server-only";
import crypto from "crypto";
import * as OTPAuth from "otpauth";
import QRCode from "qrcode";
import { encryptSecret, decryptSecret } from "./secretCodec";
import { hashPassword, verifyPassword } from "./password";
import { checkRateLimit } from "./rateLimit";

/**
 * Admin TOTP (RFC 6238) via the established `otpauth` library — never hand-
 * rolled. The secret is encrypted at rest with the same AES-256-GCM helper
 * used for deliveryOtp/buyerToken (secretCodec.ts), because verification
 * needs the raw secret back, not just a one-way check. Recovery codes are
 * long-lived, high-value, bypass-everything credentials — closer in risk
 * profile to a password than to a 10-minute OTP — so they reuse the scrypt
 * password hasher (password.ts) rather than the sha256 OTP hasher.
 */

const ISSUER = "TrustPay NG";
const RECOVERY_CODE_COUNT = 10;
const TOTP_WINDOW = 1; // ±1 step (30s) of clock drift tolerance

function buildTotp(secretBase32: string, accountLabel: string): OTPAuth.TOTP {
  return new OTPAuth.TOTP({
    issuer: ISSUER,
    label: accountLabel,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
}

/** Generates a fresh base32 TOTP secret (20 random bytes, per RFC 4226 §4). */
export function generateMfaSecret(): string {
  return new OTPAuth.Secret({ size: 20 }).base32;
}

export function encryptMfaSecret(secretBase32: string): string {
  return encryptSecret(secretBase32);
}

/** Returns the raw base32 secret, or null if missing/tampered. */
export function decryptMfaSecret(encrypted: string | null | undefined): string | null {
  return decryptSecret(encrypted);
}

/** `otpauth://totp/...` enrollment URI, rendered as a scannable QR data URL. */
export async function buildEnrollmentQrDataUrl(
  secretBase32: string,
  accountLabel: string
): Promise<{ qrDataUrl: string; otpauthUri: string }> {
  const totp = buildTotp(secretBase32, accountLabel);
  const otpauthUri = totp.toString();
  const qrDataUrl = await QRCode.toDataURL(otpauthUri);
  return { qrDataUrl, otpauthUri };
}

export interface TotpCheckResult {
  valid: boolean;
  /** TOTP counter consumed by this code, to persist and reject on replay. */
  usedCounter: number | null;
}

/**
 * Verifies a 6-digit code against the secret. `afterCounter` (the counter
 * last accepted for this admin) is passed through to `validate()` so a
 * previously-used code — e.g. intercepted and replayed within its 30s
 * window — can never be accepted twice.
 */
export function verifyTotpCode(
  secretBase32: string,
  token: string,
  accountLabel: string,
  afterCounter: number | null
): TotpCheckResult {
  const cleaned = token.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(cleaned)) return { valid: false, usedCounter: null };

  const totp = buildTotp(secretBase32, accountLabel);
  const timestamp = Date.now();
  const delta = totp.validate({
    token: cleaned,
    timestamp,
    window: TOTP_WINDOW,
  });
  if (delta === null) return { valid: false, usedCounter: null };

  const counter = Math.floor(timestamp / 1000 / totp.period) + delta;
  if (afterCounter !== null && counter <= afterCounter) {
    // Valid code, but already consumed (or older than the last accepted one) — replay.
    return { valid: false, usedCounter: null };
  }
  return { valid: true, usedCounter: counter };
}

function normalizeRecoveryCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Plain-text recovery codes, shown to the admin exactly once at enrollment. */
export function generateRecoveryCodes(count: number = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: count }, () => {
    const raw = crypto.randomBytes(5).toString("hex").toUpperCase(); // 10 chars
    return `${raw.slice(0, 5)}-${raw.slice(5, 10)}`;
  });
}

export async function hashRecoveryCode(code: string): Promise<string> {
  return hashPassword(normalizeRecoveryCode(code));
}

export async function recoveryCodeMatches(code: string, hash: string): Promise<boolean> {
  return verifyPassword(normalizeRecoveryCode(code), hash);
}

/** Shared throttle for both TOTP and recovery-code attempts against one admin. */
export async function checkMfaRateLimit(userId: string): Promise<{ allowed: boolean }> {
  const result = await checkRateLimit(`mfa-verify:user:${userId}`, 8, 15 * 60);
  return { allowed: result.allowed };
}
