import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

function slugify(input: string): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || "vendor";
}

/**
 * Every seller gets a public storefront slug the first time it's needed —
 * generated lazily from their business/full name rather than at signup, so
 * it costs nothing for sellers who never share their storefront. Retries
 * with a numeric suffix on a unique-slug collision.
 */
export async function ensureVendorSlug(
  userId: string,
  existing: string | null,
  nameForSlug: string
): Promise<string> {
  if (existing) return existing;

  const base = slugify(nameForSlug);
  try {
    for (let attempt = 0; attempt < 8; attempt++) {
      const candidate = attempt === 0 ? base : `${base}-${attempt + 1}`;
      try {
        await prisma.user.update({
          where: { id: userId },
          data: { vendorSlug: candidate },
        });
        return candidate;
      } catch (err) {
        const isUniqueClash =
          err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
        if (!isUniqueClash) throw err;
      }
    }

    const fallback = `${base}-${Math.random().toString(36).slice(2, 6)}`;
    await prisma.user.update({ where: { id: userId }, data: { vendorSlug: fallback } });
    return fallback;
  } catch {
    // A transient DB/pooled-connection error here must never crash the whole
    // account page. Fall back to a slug derived from the stable user id —
    // the next successful request persists a human-readable one instead.
    return `vendor-${userId.slice(-8)}`;
  }
}
