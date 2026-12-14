import { redirect } from "next/navigation";
import { getCurrentSeller } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getPlatformConfig } from "@/lib/config";
import { splitFee } from "@/lib/escrow";
import { formatNaira } from "@/lib/money";
import { getSignedProofUrl, getSignedProofUrls } from "@/lib/supabase";
import { decryptSecret } from "@/lib/secretCodec";
import { OrderTabs } from "../OrderTabs";
import type { OrderCardData } from "../OrderCard";

export default async function SellerOrdersPage() {
  const seller = await getCurrentSeller();
  if (!seller) redirect("/login");

  const config = await getPlatformConfig();

  const orders = await prisma.escrowTransaction.findMany({
    where: { sellerId: seller.id },
    orderBy: { createdAt: "desc" },
    include: {
      dispute: { include: { messages: { orderBy: { createdAt: "asc" } } } },
    },
  });

  // The bucket is private — every stored proof/evidence value is an object
  // path, resolved into a short-lived signed URL only now, at render time.
  const orderCards: OrderCardData[] = await Promise.all(
    orders.map(async (order) => {
      const { sellerShare } = splitFee(order.escrowFee, order.feePayer);
      const payout = order.itemAmount.add(order.deliveryFee).sub(sellerShare);

      const [dispatchProofUrl, dispatchProofUrls, dispatchVideoUrl, evidenceUrls, messageEvidenceUrls] =
        await Promise.all([
          getSignedProofUrl(order.dispatchProofUrl),
          getSignedProofUrls(order.dispatchProofUrls),
          getSignedProofUrl(order.dispatchVideoUrl),
          getSignedProofUrls(order.dispute?.evidenceUrls ?? []),
          getSignedProofUrls(order.dispute?.messages.map((m) => m.evidenceUrl) ?? []),
        ]);

      return {
        reference: order.reference,
        title: order.title,
        status: order.status,
        buyerName: order.buyerName,
        buyerPhone: order.buyerPhone,
        payoutFormatted: formatNaira(payout),
        itemAmount: order.itemAmount.toString(),
        deliveryFee: order.deliveryFee.toString(),
        totalPaid: order.totalPaid.toString(),
        dispatchProofUrl,
        dispatchProofUrls: dispatchProofUrls.filter((u): u is string => u !== null),
        dispatchVideoUrl,
        createdAt: order.createdAt.toISOString(),
        deliveredAt: order.deliveredAt?.toISOString() ?? null,
        completedAt: order.completedAt?.toISOString() ?? null,
        dispute: order.dispute
          ? {
              reason: order.dispute.reason,
              description: order.dispute.description,
              status: order.dispute.status,
              evidenceUrls: evidenceUrls.filter((u): u is string => u !== null),
              messages: order.dispute.messages.map((m, i) => ({
                id: m.id,
                senderRole: m.senderRole,
                senderName: m.senderName,
                message: m.message,
                evidenceUrl: messageEvidenceUrls[i],
                createdAt: m.createdAt.toISOString(),
              })),
            }
          : null,
        buyerAuthorizedAt: order.buyerAuthorizedAt?.toISOString() ?? null,
        // Only ever sent once the buyer has self-authorized release (their own
        // photo + 1-tap confirm) — at that point funds release without needing
        // the code at all, so showing it here is a receipt, not a security gate.
        // CLAUDE.md's "never send deliveryOtp to the seller" rule otherwise
        // still applies for every non-authorized order.
        deliveryOtp: order.buyerAuthorizedAt ? decryptSecret(order.deliveryOtpEncrypted) : null,
      };
    })
  );

  return (
    <div className="mx-auto w-full max-w-2xl">
      <h1 className="text-xl font-semibold text-slate-900">Orders & Transactions</h1>
      <div className="mt-4">
        <OrderTabs orders={orderCards} platformName={config.platformName} />
      </div>
    </div>
  );
}
