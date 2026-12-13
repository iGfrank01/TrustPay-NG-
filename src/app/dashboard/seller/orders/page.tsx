import { redirect } from "next/navigation";
import { getCurrentSeller } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getPlatformConfig } from "@/lib/config";
import { splitFee } from "@/lib/escrow";
import { formatNaira } from "@/lib/money";
import { OrderTabs } from "../OrderTabs";
import type { OrderCardData } from "../OrderCard";

export default async function SellerOrdersPage() {
  const seller = await getCurrentSeller();
  if (!seller) redirect("/login");

  const config = await getPlatformConfig();

  const orders = await prisma.escrowTransaction.findMany({
    where: { sellerId: seller.id },
    orderBy: { createdAt: "desc" },
    include: { dispute: true },
  });

  const orderCards: OrderCardData[] = orders.map((order) => {
    const { sellerShare } = splitFee(order.escrowFee, order.feePayer);
    const payout = order.itemAmount.add(order.deliveryFee).sub(sellerShare);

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
      dispatchProofUrl: order.dispatchProofUrl,
      createdAt: order.createdAt.toISOString(),
      deliveredAt: order.deliveredAt?.toISOString() ?? null,
      completedAt: order.completedAt?.toISOString() ?? null,
      dispute: order.dispute
        ? {
            reason: order.dispute.reason,
            description: order.dispute.description,
            status: order.dispute.status,
          }
        : null,
      buyerAuthorizedAt: order.buyerAuthorizedAt?.toISOString() ?? null,
    };
  });

  return (
    <div className="mx-auto w-full max-w-2xl">
      <h1 className="text-xl font-semibold text-slate-900">Orders & Transactions</h1>
      <div className="mt-4">
        <OrderTabs orders={orderCards} platformName={config.platformName} />
      </div>
    </div>
  );
}
