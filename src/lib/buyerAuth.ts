import "server-only";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { decryptSecret, generateBuyerToken, secretMatches } from "@/lib/secretCodec";

/** Shared cookie options for the per-order buyer identity token. 60 days
 *  comfortably outlives the escrow/dispute lifecycle. */
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 60;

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

/** True if the current request's cookie proves buyer identity for this order. */
export async function isBuyerAuthenticated(
  reference: string,
  buyerTokenHash: string | null
): Promise<boolean> {
  if (!buyerTokenHash) return false;
  const token = await getBuyerTokenFromCookie(reference);
  return secretMatches(token, buyerTokenHash);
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
      data: { buyerTokenHash: fresh.hash, buyerTokenEncrypted: fresh.encrypted },
    });
    raw = fresh.raw;
  }
  return buildBuyerLink(appOrigin, transaction.reference, raw);
}
