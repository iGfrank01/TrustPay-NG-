import { redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentSeller } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { logoutAction } from "@/app/actions/auth";
import { listBanks, type BankListItem } from "@/lib/paystack";
import { getPlatformConfig, resolveSellerFeePercent } from "@/lib/config";
import { splitFee } from "@/lib/escrow";
import { formatNaira } from "@/lib/money";
import { CreateLinkForm } from "./CreateLinkForm";
import { BankForm } from "./BankForm";
import { OrderTabs } from "./OrderTabs";
import type { OrderCardData } from "./OrderCard";

export default async function SellerDashboardPage() {
  const seller = await getCurrentSeller();
  if (!seller) redirect("/login");

  const config = await getPlatformConfig();
  const feeConfig = {
    feePercent: resolveSellerFeePercent(seller, config),
    minFeeKobo: config.minEscrowFeeKobo,
    maxFeeKobo: config.maxEscrowFeeKobo,
  };

  const orders = await prisma.escrowTransaction.findMany({
    where: { sellerId: seller.id },
    orderBy: { createdAt: "desc" },
    include: { dispute: true },
  });

  let banks: BankListItem[] = [];
  try {
    banks = await listBanks();
  } catch {
    // Paystack key not configured yet — bank form will just show no options.
  }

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
    };
  });

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <Link href="/" className="inline-block">
        {/* eslint-disable-next-line @next/next/no-img-element -- static vector logo, next/image's optimizer rejects SVG */}
        <img src="/logo.svg" alt={config.platformName} width={140} height={36} />
      </Link>

      <div className="mt-8 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            {seller.businessName || seller.fullName}
          </h1>
          <p className="text-sm text-slate-500">{seller.email}</p>
        </div>
        <form action={logoutAction}>
          <button className="text-sm text-slate-500 underline hover:text-slate-700">
            Sign out
          </button>
        </form>
      </div>

      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
          <h2 className="text-sm font-semibold text-slate-900">
            New Escrow Link
          </h2>
          <div className="mt-4">
            <CreateLinkForm feeConfig={feeConfig} />
          </div>
        </section>

        <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
          <h2 className="text-sm font-semibold text-slate-900">Payouts</h2>
          <div className="mt-4">
            <BankForm
              banks={banks}
              accountName={seller.accountName}
              walletBalance={seller.walletBalance.toString()}
              hasRecipient={Boolean(seller.paystackRecipientCode)}
              payoutSlaHours={config.payoutSlaHours}
            />
          </div>
        </section>
      </div>

      <section className="mt-8">
        <h2 className="text-sm font-semibold text-slate-900">Your Orders</h2>
        <div className="mt-4">
          <OrderTabs orders={orderCards} platformName={config.platformName} />
        </div>
      </section>
    </div>
  );
}
