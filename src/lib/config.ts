import "server-only";
import { unstable_cache, revalidateTag } from "next/cache";
import { prisma } from "@/lib/prisma";
import type { PlatformConfig } from "@prisma/client";

export type { PlatformConfig };

const CONFIG_ID = "default";
export const PLATFORM_CONFIG_TAG = "platform-config";

async function loadPlatformConfig(): Promise<PlatformConfig> {
  // upsert-on-read: guarantees a row exists (and the schema's defaults apply)
  // without requiring a separate seed step on a fresh database.
  return prisma.platformConfig.upsert({
    where: { id: CONFIG_ID },
    update: {},
    create: { id: CONFIG_ID },
  });
}

/**
 * Cached, server-only source of every founder/admin-configurable fee, cap,
 * limit, timer and toggle. Tagged "platform-config" so admin saves can
 * revalidate it instantly via revalidatePlatformConfig() below — never read
 * PlatformConfig straight off `prisma` elsewhere, and never hardcode a fee %,
 * cap, limit, timer or copy string that belongs here.
 */
export const getPlatformConfig = unstable_cache(
  loadPlatformConfig,
  ["platform-config"],
  { tags: [PLATFORM_CONFIG_TAG] }
);

export function revalidatePlatformConfig() {
  revalidateTag(PLATFORM_CONFIG_TAG);
}

/** The fee % to apply for a given seller: their VIP/partner override, else the platform default. */
export function resolveSellerFeePercent(
  seller: { customFeePercent: number | null },
  config: PlatformConfig
): number {
  return seller.customFeePercent ?? config.escrowFeePercent;
}
