import "server-only";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { decryptSecret, generateBuyerToken, secretMatches } from "@/lib/secretCodec";

/** Shared cookie options for the per-order buyer identity token. 60 days
 *  comfortably outlives the escrow/dispute lifecycle. */
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 60;

/** How long an issued buyer token itself (independent of the cookie) stays
 *  valid — a safety net against a leaked link (forwarded SMS, shared
 *  screenshot, browser history) granting access forever. Generous enough to
 *  never interrupt a legitimate buyer mid-order. */
export const BUYER_TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 180;

export function buyerTokenExpiry(): Date {
  return new Date(Date.now() + BUYER_TOKEN_TTL_MS);
}

export function buyerTokenCookieName(reference: string): string {
  return `tp_buyer_${reference}`;
}

export function buyerTokenCookieOptions() {
  return {
    httpOnly: true as const,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: COOKIE_MAX_AGE_SECONDS,
  };
}

/** Sets the buyer-identity cookie for this order. Only callable from a
 *  Server Action or Route Handler (Next.js cookie-write constraint). */
export async function setBuyerTokenCookie(reference: string, token: string): Promise<void> {
  const store = await cookies();
  store.set(buyerTokenCookieName(reference), token, buyerTokenCookieOptions());
}

export async function getBuyerTokenFromCookie(reference: string): Promise<string | null> {
  const store = await cookies();
  return store.get(buyerTokenCookieName(reference))?.value ?? null;
}

/** True if the current request's cookie proves buyer identity for this
 *  order, and the token hasn't passed its own expiry (a leaked link isn't
 *  valid forever, independent of however long the cookie itself survives). */
export async function isBuyerAuthenticated(
  reference: string,
  transaction: { buyerTokenHash: string | null; buyerTokenExpiresAt: Date | null }
): Promise<boolean> {
  if (!transaction.buyerTokenHash) return false;
  if (transaction.buyerTokenExpiresAt && transaction.buyerTokenExpiresAt < new Date()) return false;
  const token = await getBuyerTokenFromCookie(reference);
  return secretMatches(token, transaction.buyerTokenHash);
}

export function buildBuyerLink(appOrigin: string, reference: string, token: string): string {
  return `${appOrigin}/api/buyer-link/${reference}?t=${token}`;
}

/**
 * Returns a ready-to-send buyer link for this order, decrypting the existing
 * token if one was already issued at checkout, or lazily issuing a fresh one
 * (persisting it) for orders created before this feature existed.
 */
export async function ensureBuyerLink(
  transaction: { id: string; reference: string; buyerTokenEncrypted: string | null },
  appOrigin: string
): Promise<string> {
  let raw = decryptSecret(transaction.buyerTokenEncrypted);
  if (!raw) {
    const fresh = generateBuyerToken();
    await prisma.escrowTransaction.update({
      where: { id: transaction.id },
      data: {
        buyerTokenHash: fresh.hash,
        buyerTokenEncrypted: fresh.encrypted,
        buyerTokenExpiresAt: buyerTokenExpiry(),
      },
    });
    raw = fresh.raw;
  }
  return buildBuyerLink(appOrigin, transaction.reference, raw);
}
