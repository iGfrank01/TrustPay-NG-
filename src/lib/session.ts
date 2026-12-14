import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { SESSION_COOKIE, signSession, verifySession } from "@/lib/session-core";

const MFA_PENDING_COOKIE_MAX_AGE_SECONDS = 60 * 10; // matches session-core's MAX_MFA_PENDING_AGE_MS

/**
 * Minimal signed-cookie session for sellers, standing in for the Auth.js v5 /
 * Clerk integration named in the tech stack until that phase is built. Buyers
 * never need an account (Flow B is purely reference-based), so this only
 * covers the seller dashboard.
 */

const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

/** Issues a session cookie binding the user's *current* sessionVersion, so a
 *  later bump (see bumpSessionVersion) revokes this specific cookie. */
export async function createSession(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { sessionVersion: true },
  });

  const store = await cookies();
  store.set(SESSION_COOKIE, await signSession(userId, user?.sessionVersion ?? 0), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: COOKIE_MAX_AGE_SECONDS,
  });
}

export async function destroySession() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

/** Issued the instant an admin's password verifies, when that admin has MFA
 *  enabled — proves nothing more than "the password was correct"; every
 *  protected route treats this exactly like no session until the matching
 *  TOTP/recovery code check replaces it with createSession's full session. */
export async function createPendingMfaSession(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { sessionVersion: true },
  });

  const store = await cookies();
  store.set(SESSION_COOKIE, await signSession(userId, user?.sessionVersion ?? 0, "mfa_pending"), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MFA_PENDING_COOKIE_MAX_AGE_SECONDS,
  });
}

/** Reads back a pending-MFA session — used only by the MFA-verify step to
 *  learn which account is completing login. Returns null for a missing,
 *  expired, revoked, or already-"full" token: this must never be usable as
 *  a substitute for a real session anywhere else. */
export async function getPendingMfaUserId(): Promise<string | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const payload = await verifySession(token);
  if (!payload || payload.purpose !== "mfa_pending") return null;

  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: { sessionVersion: true, role: true },
  });
  if (!user || user.role !== "ADMIN") return null;
  if (user.sessionVersion !== payload.sessionVersion) return null;

  return payload.userId;
}

/** Increments this user's sessionVersion, instantly invalidating every
 *  session cookie issued before this call (password reset, admin suspend,
 *  or any future "log out of all devices" action) — the next request on an
 *  old cookie still verifies cryptographically but fails the version check
 *  in getCurrentSeller/getCurrentAdmin below. Caller supplies `tx` so this
 *  composes with whatever transaction is already changing the account. */
export async function bumpSessionVersion(
  tx: { user: { update: typeof prisma.user.update } },
  userId: string
): Promise<void> {
  await tx.user.update({
    where: { id: userId },
    data: { sessionVersion: { increment: 1 } },
  });
}

export async function getSessionUserId(): Promise<string | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const payload = await verifySession(token);
  return payload?.userId ?? null;
}

// cache()'d so a layout and its child page (each calling this independently)
// share one DB lookup per request instead of two.
export const getCurrentSeller = cache(async function getCurrentSeller() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const payload = await verifySession(token);
  if (!payload || payload.purpose !== "full") return null;

  const user = await prisma.user.findUnique({ where: { id: payload.userId } });
  if (!user || user.role !== "SELLER") return null;
  if (user.sessionVersion !== payload.sessionVersion) return null; // revoked

  return user;
});

export const getCurrentAdmin = cache(async function getCurrentAdmin() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const payload = await verifySession(token);
  // A "mfa_pending" token proves only that the password was correct — it
  // must never be accepted here, or MFA would be purely cosmetic.
  if (!payload || payload.purpose !== "full") return null;

  const user = await prisma.user.findUnique({ where: { id: payload.userId } });
  if (!user || user.role !== "ADMIN") return null;
  if (user.sessionVersion !== payload.sessionVersion) return null; // revoked

  return user;
});
