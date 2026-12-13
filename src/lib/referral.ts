import "server-only";
import { randomBytes } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// Avoids visually ambiguous characters (0/O, 1/I/L) in a code meant to be
// read aloud or typed from a screenshot.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function generateReferralCode(): string {
  const bytes = randomBytes(8);
  let code = "";
  for (let i = 0; i < 8; i++) code += ALPHABET[bytes[i] % ALPHABET.length];
  return code;
}

/**
 * Every seller gets a referral code the first time they open Refer & Earn —
 * generated lazily rather than at signup so it costs nothing for sellers who
 * never use the feature. Retries on the astronomically unlikely unique-code
 * collision.
 */
export async function ensureReferralCode(
  userId: string,
  existing: string | null
): Promise<string> {
  if (existing) return existing;

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateReferralCode();
    try {
      await prisma.user.update({
        where: { id: userId },
        data: { referralCode: code },
      });
      return code;
    } catch (err) {
      const isUniqueClash =
        err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
      if (!isUniqueClash) throw err;
    }
  }

  throw new Error("Could not generate a unique referral code");
}
