import { notFound, redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getPlatformConfig, resolveSellerFeePercent } from "@/lib/config";
import { calculateFees, getSellerOrderCap } from "@/lib/escrow";
import { generateReference } from "@/lib/reference";

const MAX_REFERENCE_RETRIES = 5;
const DEDUPE_WINDOW_MS = 30 * 60 * 1000;

/**
 * Buyer-facing entry point for a seller's permanent /buy/[slug] bio/ad link
 * (Instagram, TikTok, Facebook comment auto-DM). Each visit either reuses a
 * just-created, still-unpaid order for this link (so refreshing or a double
 * comment-DM doesn't spawn duplicates) or spawns a fresh TRX order with fees
 * computed fresh at buy-time — never frozen at link-creation time, so a
 * later config/fee change applies immediately to every future buyer.
 */
export default async function BuyProductLinkPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  const link = await prisma.productLink.findUnique({
    where: { slug },
    include: { seller: true },
  });
  if (!link || !link.isActive || link.seller.isSuspended) notFound();

  const existing = await prisma.escrowTransaction.findFirst({
    where: {
      productLinkId: link.id,
      status: "PENDING_PAYMENT",
      buyerId: null,
      createdAt: { gte: new Date(Date.now() - DEDUPE_WINDOW_MS) },
    },
    orderBy: { createdAt: "desc" },
  });
  if (existing) redirect(`/pay/${existing.reference}`);

  const config = await getPlatformConfig();

  const tierCap = getSellerOrderCap(link.seller.kycTier, config);
  if (Number(link.itemAmount) > tierCap) notFound();

  const feePercent = resolveSellerFeePercent(link.seller, config);
  const fees = calculateFees(link.itemAmount, link.deliveryFee, link.feePayer, {
    feePercent,
    minFeeKobo: config.minEscrowFeeKobo,
    maxFeeKobo: config.maxEscrowFeeKobo,
  });

  let createdReference: string | null = null;
  for (let attempt = 0; attempt < MAX_REFERENCE_RETRIES; attempt++) {
    try {
      const transaction = await prisma.$transaction(async (tx) => {
        const created = await tx.escrowTransaction.create({
          data: {
            reference: generateReference(),
            title: link.title,
            description: link.description,
            itemAmount: link.itemAmount,
            deliveryFee: link.deliveryFee,
            escrowFee: fees.escrowFee,
            feePercentApplied: fees.feePercentApplied,
            feePayer: link.feePayer,
            totalPaid: fees.totalPaid,
            sellerId: link.sellerId,
            productLinkId: link.id,
          },
        });
        await tx.productLink.update({
          where: { id: link.id },
          data: { orderCount: { increment: 1 } },
        });
        return created;
      });
      createdReference = transaction.reference;
      break;
    } catch (err) {
      const isReferenceCollision =
        err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
      if (!isReferenceCollision) throw err;
    }
  }

  if (!createdReference) notFound();
  redirect(`/pay/${createdReference}`);
}
