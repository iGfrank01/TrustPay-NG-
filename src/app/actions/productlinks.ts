"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentSeller } from "@/lib/session";
import { getPlatformConfig } from "@/lib/config";
import { getSellerOrderCap } from "@/lib/escrow";
import { koboToNaira, formatNaira } from "@/lib/money";
import { getAppOrigin } from "@/lib/url";
import { encryptSecret } from "@/lib/secretCodec";

const MAX_SLUG_RETRIES = 5;

function slugify(input: string): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || "item";
}

const createProductLinkSchema = z.object({
  title: z.string().min(2, "Enter an item name"),
  description: z.string().min(2, "Enter a short description"),
  itemAmount: z.coerce.number().positive("Enter a valid price"),
  deliveryFee: z.coerce.number().min(0, "Enter a valid delivery fee"),
  feePayer: z.enum(["SELLER", "BUYER", "SPLIT"]),
});

export interface ProductLinkState {
  error?: string;
  success?: boolean;
}

/** Creates a permanent, reusable /buy/[slug] link for an Instagram/TikTok
 *  bio or ad — fees are deliberately NOT frozen here; each buyer visit
 *  computes them fresh (see createOrderFromProductLinkAction). */
export async function createProductLinkAction(
  _prevState: ProductLinkState,
  formData: FormData
): Promise<ProductLinkState> {
  const seller = await getCurrentSeller();
  if (!seller) return { error: "Please sign in as a seller" };
  if (seller.isSuspended) {
    return { error: seller.suspendedReason ?? "Your account has been suspended." };
  }

  const parsed = createProductLinkSchema.safeParse({
    title: formData.get("title"),
    description: formData.get("description"),
    itemAmount: formData.get("itemAmount"),
    deliveryFee: formData.get("deliveryFee"),
    feePayer: formData.get("feePayer"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { title, description, itemAmount, deliveryFee, feePayer } = parsed.data;

  const config = await getPlatformConfig();
  const minOrder = koboToNaira(config.minOrderAmountKobo);
  const tierCap = getSellerOrderCap(seller.kycTier, config);
  if (itemAmount < minOrder || itemAmount > tierCap) {
    return {
      error: `Item price must be between ${formatNaira(minOrder)} and ${formatNaira(tierCap)} for your current KYC tier.`,
    };
  }

  const base = slugify(title);
  for (let attempt = 0; attempt < MAX_SLUG_RETRIES; attempt++) {
    const slug = attempt === 0 ? base : `${base}-${attempt + 1}`;
    try {
      const link = await prisma.productLink.create({
        data: {
          slug,
          sellerId: seller.id,
          title,
          description,
          itemAmount,
          deliveryFee,
          feePayer,
        },
      });
      await prisma.autoReplyRule.create({
        data: {
          sellerId: seller.id,
          productLinkId: link.id,
          replyText: "Check your DMs! 📩",
          dmText: `Hi! Here's your secure checkout link for "${title}": ${await getAppOrigin()}/buy/${slug}`,
        },
      });
      revalidatePath("/dashboard/seller/products");
      return { success: true };
    } catch (err) {
      const isSlugClash =
        err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
      if (!isSlugClash) throw err;
    }
  }

  return { error: "Could not generate a unique link. Try a slightly different item name." };
}

const toggleSchema = z.object({ id: z.string() });

export async function toggleProductLinkAction(formData: FormData): Promise<void> {
  const seller = await getCurrentSeller();
  if (!seller) return;

  const parsed = toggleSchema.safeParse({ id: formData.get("id") });
  if (!parsed.success) return;

  const link = await prisma.productLink.findUnique({ where: { id: parsed.data.id } });
  if (!link || link.sellerId !== seller.id) return;

  await prisma.productLink.update({
    where: { id: link.id },
    data: { isActive: !link.isActive },
  });
  revalidatePath("/dashboard/seller/products");
}

const autoReplySchema = z.object({
  productLinkId: z.string(),
  replyText: z.string().min(1, "Enter a public reply").max(200),
  dmText: z.string().min(1, "Enter a DM message").max(1000),
});

export interface AutoReplyState {
  error?: string;
  success?: boolean;
}

export async function updateAutoReplyRuleAction(
  _prevState: AutoReplyState,
  formData: FormData
): Promise<AutoReplyState> {
  const seller = await getCurrentSeller();
  if (!seller) return { error: "Please sign in as a seller" };

  const parsed = autoReplySchema.safeParse({
    productLinkId: formData.get("productLinkId"),
    replyText: formData.get("replyText"),
    dmText: formData.get("dmText"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const rule = await prisma.autoReplyRule.findFirst({
    where: { productLinkId: parsed.data.productLinkId, sellerId: seller.id },
  });
  if (!rule) return { error: "Auto-reply rule not found" };

  await prisma.autoReplyRule.update({
    where: { id: rule.id },
    data: { replyText: parsed.data.replyText, dmText: parsed.data.dmText },
  });
  revalidatePath("/dashboard/seller/products");
  return { success: true };
}

const metaSetupSchema = z.object({
  metaPageId: z.string().min(1, "Enter your Facebook/Instagram Page ID"),
  metaPageAccessToken: z.string().min(1, "Enter your Page Access Token"),
});

export interface MetaSetupState {
  error?: string;
  success?: boolean;
}

/** Stores the seller's manually-generated Meta Page Access Token — a
 *  pragmatic MVP: full OAuth would need Meta's own App Review process,
 *  outside what this codebase alone can satisfy. */
export async function updateMetaSetupAction(
  _prevState: MetaSetupState,
  formData: FormData
): Promise<MetaSetupState> {
  const seller = await getCurrentSeller();
  if (!seller) return { error: "Please sign in as a seller" };

  const parsed = metaSetupSchema.safeParse({
    metaPageId: formData.get("metaPageId"),
    metaPageAccessToken: formData.get("metaPageAccessToken"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  try {
    await prisma.user.update({
      where: { id: seller.id },
      data: {
        metaPageId: parsed.data.metaPageId,
        // Encrypted at rest; the plaintext metaPageAccessToken column is no
        // longer written — a Page Access Token grants real posting/DM
        // control of the seller's connected Page, so a DB read alone must
        // never be enough to recover it.
        metaPageAccessToken: null,
        metaPageAccessTokenEncrypted: encryptSecret(parsed.data.metaPageAccessToken),
      },
    });
  } catch (err) {
    const isPageIdClash =
      err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
    if (isPageIdClash) {
      return { error: "That Page ID is already connected to another TrustPay account." };
    }
    throw err;
  }

  revalidatePath("/dashboard/seller/account");
  return { success: true };
}

const storeProfileSchema = z.object({
  storeBio: z.string().trim().max(160, "Keep your bio under 160 characters").optional(),
  storeLocation: z.string().trim().max(80, "Keep your location under 80 characters").optional(),
});

export interface StoreProfileState {
  error?: string;
  success?: boolean;
}

/** Optional bio/location shown on the seller's public storefront header (/v/[slug]). */
export async function updateStoreProfileAction(
  _prevState: StoreProfileState,
  formData: FormData
): Promise<StoreProfileState> {
  const seller = await getCurrentSeller();
  if (!seller) return { error: "Please sign in as a seller" };

  const parsed = storeProfileSchema.safeParse({
    storeBio: formData.get("storeBio") || undefined,
    storeLocation: formData.get("storeLocation") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  await prisma.user.update({
    where: { id: seller.id },
    data: {
      storeBio: parsed.data.storeBio || null,
      storeLocation: parsed.data.storeLocation || null,
    },
  });

  revalidatePath("/dashboard/seller/account");
  revalidatePath(`/v/${seller.vendorSlug}`);
  return { success: true };
}
