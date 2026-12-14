import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { SESSION_COOKIE, signSession, verifySession } from "@/lib/session-core";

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
  if (!payload) return null;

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
  if (!payload) return null;

  const user = await prisma.user.findUnique({ where: { id: payload.userId } });
  if (!user || user.role !== "ADMIN") return null;
  if (user.sessionVersion !== payload.sessionVersion) return null; // revoked

  return user;
});
