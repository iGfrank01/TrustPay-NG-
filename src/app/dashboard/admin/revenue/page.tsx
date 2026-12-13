import { TrendingUp, Wallet, Lock, Receipt, Calculator, Trophy } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { formatNaira } from "@/lib/money";
import { Kpi } from "@/components/admin/Kpi";

const FUNDED_OR_LATER = new Set([
  "FUNDED",
  "DISPATCHED",
  "DELIVERED_PENDING",
  "COMPLETED",
  "DISPUTED",
  "REFUNDED",
]);
const ACTIVE_ESCROW_STATUSES = new Set([
  "FUNDED",
  "DISPATCHED",
  "DELIVERED_PENDING",
  "DISPUTED",
]);

export default async function AdminRevenuePage() {
  const transactions = await prisma.escrowTransaction.findMany({
    select: {
      status: true,
      itemAmount: true,
      deliveryFee: true,
      escrowFee: true,
      sellerId: true,
      seller: { select: { businessName: true, fullName: true } },
    },
  });

  // "Settled" = money that has actually left for the seller, whether via an
  // instant Paystack transfer (no PayoutRequest row at all) or a Starter
  // Business withdrawal an admin later marked PAID — so take every
  // withdrawal debit and subtract only the ones still queued/unpaid.
  const [allWithdrawalDebits, pendingPayoutsAgg] = await Promise.all([
    prisma.ledgerEntry.aggregate({
      where: { type: "DEBIT", description: { startsWith: "Withdrawal to" } },
      _sum: { amount: true },
    }),
    prisma.payoutRequest.aggregate({
      where: { status: "PENDING_MANUAL" },
      _sum: { amount: true },
    }),
  ]);

  let gmv = 0;
  let grossFeesCollected = 0;
  let pendingEscrowLiability = 0;
  let fundedOrLaterCount = 0;
  const gmvBySeller = new Map<string, { name: string; gmv: number }>();

  for (const t of transactions) {
    const itemPlusDelivery = Number(t.itemAmount) + Number(t.deliveryFee);
    if (FUNDED_OR_LATER.has(t.status)) {
      gmv += itemPlusDelivery;
      fundedOrLaterCount += 1;
      const name = t.seller.businessName || t.seller.fullName;
      const entry = gmvBySeller.get(t.sellerId) ?? { name, gmv: 0 };
      entry.gmv += itemPlusDelivery;
      gmvBySeller.set(t.sellerId, entry);
    }
    if (t.status === "COMPLETED") grossFeesCollected += Number(t.escrowFee);
    if (ACTIVE_ESCROW_STATUSES.has(t.status)) pendingEscrowLiability += itemPlusDelivery;
  }

  const averageOrderValue = fundedOrLaterCount > 0 ? gmv / fundedOrLaterCount : 0;
  const totalPayoutsSettled =
    Number(allWithdrawalDebits._sum.amount ?? 0) -
    Number(pendingPayoutsAgg._sum.amount ?? 0);

  const topVendors = Array.from(gmvBySeller.values())
    .sort((a, b) => b.gmv - a.gmv)
    .slice(0, 5);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-8">
      <h1 className="text-xl font-semibold text-slate-900">Revenue & Analytics</h1>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3">
        <Kpi label="Total GMV" value={formatNaira(gmv)} icon={TrendingUp} color="indigo" />
        <Kpi
          label="Gross Escrow Fees Collected"
          value={formatNaira(grossFeesCollected)}
          icon={Wallet}
          color="emerald"
        />
        <Kpi
          label="Pending Escrow Liability"
          value={formatNaira(pendingEscrowLiability)}
          icon={Lock}
          color="amber"
        />
        <Kpi
          label="Total Payouts Settled"
          value={formatNaira(totalPayoutsSettled)}
          icon={Receipt}
          color="blue"
        />
        <Kpi
          label="Average Order Value"
          value={formatNaira(averageOrderValue)}
          icon={Calculator}
          color="indigo"
        />
      </div>

      <section>
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <Trophy className="h-4 w-4 text-amber-500" />
          Top Performing Vendors by Volume
        </h2>
        <div className="mt-3 space-y-2">
          {topVendors.length === 0 && (
            <p className="text-sm text-slate-500">No funded orders yet.</p>
          )}
          {topVendors.map((v, i) => (
            <div
              key={v.name + i}
              className="flex items-center justify-between rounded-xl bg-white p-3.5 shadow-sm ring-1 ring-slate-900/5"
            >
              <div className="flex items-center gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                  {i + 1}
                </span>
                <p className="text-sm font-medium text-slate-900">{v.name}</p>
              </div>
              <p className="text-sm font-bold text-slate-900">{formatNaira(v.gmv)}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
