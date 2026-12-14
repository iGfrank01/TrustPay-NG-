import "server-only";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";

/**
 * Postgres-backed sliding-window rate limiter for login, signup, password
 * reset, the admin setup key, order tracking and the bank-account lookup.
 * (The separate "N wrong tries voids the code" pattern for signup/withdrawal/
 * delivery OTP lives next to each of those flows instead, since it clears a
 * specific hash field rather than counting generic hits.)
 */

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds?: number;
}

/** Records this attempt and checks whether `bucket` has exceeded `max` hits
 *  within the last `windowSeconds`. Call once per attempt, before doing the
 *  work the bucket guards. */
export async function checkRateLimit(
  bucket: string,
  max: number,
  windowSeconds: number
): Promise<RateLimitResult> {
  const windowStart = new Date(Date.now() - windowSeconds * 1000);

  await prisma.rateLimitHit.create({ data: { bucket } });

  const count = await prisma.rateLimitHit.count({
    where: { bucket, createdAt: { gte: windowStart } },
  });

  if (count > max) {
    return { allowed: false, retryAfterSeconds: windowSeconds };
  }
  return { allowed: true };
}

/** Clears prior hits for a bucket — used after a successful login, so a
 *  legitimate user isn't penalized by earlier failed attempts. */
export async function clearRateLimit(bucket: string): Promise<void> {
  await prisma.rateLimitHit.deleteMany({ where: { bucket } });
}

export async function getClientIp(): Promise<string | null> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
}

export function ipBucket(prefix: string, ip: string | null): string {
  return `${prefix}:ip:${ip ?? "unknown"}`;
}

export function emailBucket(prefix: string, email: string): string {
  return `${prefix}:email:${email.trim().toLowerCase()}`;
}

export const RATE_LIMIT_MESSAGE =
  "Too many attempts. Please wait a few minutes and try again.";
