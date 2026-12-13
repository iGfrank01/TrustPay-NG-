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

export async function createSession(userId: string) {
  const store = await cookies();
  store.set(SESSION_COOKIE, await signSession(userId), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function destroySession() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

export async function getSessionUserId(): Promise<string | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return await verifySession(token);
}

// cache()'d so a layout and its child page (each calling this independently)
// share one DB lookup per request instead of two.
export const getCurrentSeller = cache(async function getCurrentSeller() {
  const userId = await getSessionUserId();
  if (!userId) return null;

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.role !== "SELLER") return null;

  return user;
});

export const getCurrentAdmin = cache(async function getCurrentAdmin() {
  const userId = await getSessionUserId();
  if (!userId) return null;

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.role !== "ADMIN") return null;

  return user;
});
