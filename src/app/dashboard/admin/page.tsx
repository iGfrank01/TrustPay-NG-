import Link from "next/link";
import { TrendingUp, Wallet, Lock, Users as UsersIcon, AlertTriangle, Receipt, BadgeCheck, Banknote, ShieldCheck } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { formatNaira } from "@/lib/money";
import { getSignedProofUrl, getSignedProofUrls } from "@/lib/supabase";
import { getCurrentAdmin } from "@/lib/session";
import { Kpi } from "@/components/admin/Kpi";
import { DisputeCard } from "./DisputeCard";
import { PayoutRequestCard } from "./PayoutRequestCard";
import { RefundRequestCard } from "./RefundRequestCard";
import { PendingApprovalCard } from "./PendingApprovalCard";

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

export default async function AdminOverviewPage() {
  const admin = await getCurrentAdmin();

  const [
    transactions,
    pendingPayouts,
    paidPayouts,
    pendingRefunds,
    paidRefunds,
    sellerCount,
    buyerCount,
    pendingKyc,
    pendingApprovalsRaw,
  ] = await Promise.all([
      prisma.escrowTransaction.findMany({
        select: {
          status: true,
          itemAmount: true,
          deliveryFee: true,
          escrowFee: true,
          dispute: { select: { id: true } },
        },
      }),
      prisma.payoutRequest.findMany({
        where: { status: "PENDING_MANUAL" },
        include: { seller: true },
        orderBy: { createdAt: "asc" },
      }),
      prisma.payoutRequest.findMany({
        where: { status: "PAID" },
        include: { seller: true },
        orderBy: { paidAt: "desc" },
        take: 50,
      }),
      // PENDING_MANUAL: Paystack rejected the refund call outright.
      // REFUND_PENDING / REFUND_SUBMITTED: a refund was decided and is
      // waiting on (or never got) a confirmed outcome from Paystack. All
      // three need an admin's eyes — none should sit invisible just because
      // they aren't the original "manual" rejection case.
      prisma.escrowTransaction.findMany({
        where: { refundStatus: { in: ["PENDING_MANUAL", "REFUND_PENDING", "REFUND_SUBMITTED"] } },
        orderBy: { updatedAt: "asc" },
      }),
      // PAID: an admin manually confirmed settlement. REFUND_SUCCESS:
      // Paystack itself confirmed the refund processed — both are "done",
      // just confirmed by a different party.
      prisma.escrowTransaction.findMany({
        where: { refundStatus: { in: ["PAID", "REFUND_SUCCESS"] } },
        orderBy: { updatedAt: "desc" },
        take: 50,
      }),
      prisma.user.count({ where: { role: "SELLER" } }),
      prisma.user.count({ where: { role: "BUYER" } }),
      prisma.user.findMany({
        where: { kycStatus: "PENDING" },
        orderBy: { kycSubmittedAt: "asc" },
      }),
      prisma.financialApproval.findMany({
        where: { status: "PENDING" },
        orderBy: { createdAt: "asc" },
      }),
    ]);

  const initiatorIds = [...new Set(pendingApprovalsRaw.map((a) => a.initiatorId))];
  const initiators = initiatorIds.length
    ? await prisma.user.findMany({
        where: { id: { in: initiatorIds } },
        select: { id: true, email: true, fullName: true },
      })
    : [];
  const initiatorById = new Map(initiators.map((u) => [u.id, u]));

  const pendingApprovals = pendingApprovalsRaw.map((a) => {
    const initiator = initiatorById.get(a.initiatorId);
    return {
      id: a.id,
      actionType: a.actionType,
      targetType: a.targetType,
      amount: (a.amount ?? 0).toString(),
      reason: a.reason,
      initiatorLabel: initiator ? `${initiator.fullName} (${initiator.email})` : a.initiatorId,
      createdAt: a.createdAt.toISOString(),
      expiresAt: a.expiresAt.toISOString(),
      isOwnRequest: admin ? a.initiatorId === admin.id : false,
    };
  });

  const disputedOrdersRaw = await prisma.escrowTransaction.findMany({
    where: { status: "DISPUTED", dispute: { isNot: null } },
    include: { seller: true, dispute: true },
  });

  let gmv = 0;
  let netRevenue = 0;
  let activeEscrow = 0;
  let disputesEverRaised = 0;
  let fundedOrLaterCount = 0;
  for (const t of transactions) {
    const itemPlusDelivery = Number(t.itemAmount) + Number(t.deliveryFee);
    if (FUNDED_OR_LATER.has(t.status)) {
      gmv += itemPlusDelivery;
      fundedOrLaterCount += 1;
    }
    if (t.status === "COMPLETED") netRevenue += Number(t.escrowFee);
    if (ACTIVE_ESCROW_STATUSES.has(t.status)) activeEscrow += itemPlusDelivery;
    if (t.dispute) disputesEverRaised += 1;
  }
  const disputeRate =
    fundedOrLaterCount > 0 ? (disputesEverRaised / fundedOrLaterCount) * 100 : 0;

  const allEvidencePaths = disputedOrdersRaw.flatMap((o) =>
    [o.dispatchProofUrl, ...o.dispatchProofUrls, ...o.dispute!.evidenceUrls].filter(
      (p): p is string => Boolean(p)
    )
  );
  const evidenceMetaRows = allEvidencePaths.length
    ? await prisma.uploadedEvidence.findMany({
        where: { displayPath: { in: allEvidencePaths } },
      })
    : [];
  const evidenceMetaByPath = new Map(evidenceMetaRows.map((e) => [e.displayPath, e]));

  function toMetaView(path: string | null) {
    if (!path) return null;
    const row = evidenceMetaByPath.get(path);
    if (!row) return null;
    return {
      uploaderRole: row.uploaderRole,
      uploadedAt: row.createdAt.toISOString(),
      sha256: row.sha256,
      exifCapturedAt: row.exifCapturedAt?.toISOString() ?? null,
      exifDeviceModel: row.exifDeviceModel,
      flags: row.flags,
    };
  }

  const disputedOrders = await Promise.all(
    disputedOrdersRaw.map(async (order) => {
      const [dispatchProofUrl, dispatchProofUrls, dispatchVideoUrl, evidenceUrls] = await Promise.all([
        getSignedProofUrl(order.dispatchProofUrl),
        getSignedProofUrls(order.dispatchProofUrls),
        getSignedProofUrl(order.dispatchVideoUrl),
        getSignedProofUrls(order.dispute!.evidenceUrls),
      ]);
      const dispatchProofs =
        order.dispatchProofUrls.length > 0
          ? dispatchProofUrls
              .map((url, i) =>
                url ? { url, meta: toMetaView(order.dispatchProofUrls[i]) } : null
              )
              .filter((e): e is { url: string; meta: ReturnType<typeof toMetaView> } => e !== null)
          : dispatchProofUrl
            ? [{ url: dispatchProofUrl, meta: toMetaView(order.dispatchProofUrl) }]
            : [];
      return {
        reference: order.reference,
        title: order.title,
        itemAmount: order.itemAmount.toString(),
        deliveryFee: order.deliveryFee.toString(),
        sellerName: order.seller.businessName || order.seller.fullName,
        dispatchProofs,
        dispatchVideoUrl,
        buyerBankName: order.buyerBankName,
        buyerAccountNumber: order.buyerAccountNumber,
        buyerAccountName: order.buyerAccountName,
        dispute: {
          reason: order.dispute!.reason,
          description: order.dispute!.description,
          evidence: order.dispute!.evidenceUrls
            .map((path, i) => (evidenceUrls[i] ? { url: evidenceUrls[i]!, meta: toMetaView(path) } : null))
            .filter((e): e is { url: string; meta: ReturnType<typeof toMetaView> } => e !== null),
        },
      };
    })
  );

  const pendingPayoutsSerialized = pendingPayouts.map((p) => ({
    id: p.id,
    reference: p.reference,
    amount: p.amount.toString(),
    sellerName: p.seller.businessName || p.seller.fullName,
    reason: p.reason,
    createdAt: p.createdAt.toISOString(),
  }));

  const paidPayoutsSerialized = paidPayouts.map((p) => ({
    id: p.id,
    reference: p.reference,
    amount: p.amount.toString(),
    sellerName: p.seller.businessName || p.seller.fullName,
    reason: p.reason,
    createdAt: p.createdAt.toISOString(),
    paidAt: p.paidAt?.toISOString() ?? null,
  }));

  const pendingRefundsSerialized = pendingRefunds.map((t) => ({
    reference: t.reference,
    title: t.title,
    buyerName: t.buyerName,
    amount: (t.refundAmount ?? t.totalPaid).toString(),
    bankName: t.buyerBankName,
    accountNumber: t.buyerAccountNumber,
    accountName: t.buyerAccountName,
    createdAt: t.updatedAt.toISOString(),
    refundStatus: t.refundStatus,
  }));

  const paidRefundsSerialized = paidRefunds.map((t) => ({
    reference: t.reference,
    title: t.title,
    buyerName: t.buyerName,
    amount: (t.refundAmount ?? t.totalPaid).toString(),
    bankName: t.buyerBankName,
    accountNumber: t.buyerAccountNumber,
    accountName: t.buyerAccountName,
    createdAt: t.updatedAt.toISOString(),
    paidAt: t.refundPaidAt?.toISOString() ?? null,
    refundStatus: t.refundStatus,
  }));

  return (
    <div className="mx-auto w-full max-w-5xl space-y-8">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Overview & Action Queue</h1>
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-5">
          <Kpi label="Total GMV Processed" value={formatNaira(gmv)} icon={TrendingUp} color="indigo" />
          <Kpi label="Net Platform Revenue" value={formatNaira(netRevenue)} icon={Wallet} color="emerald" />
          <Kpi label="Held in Active Escrow" value={formatNaira(activeEscrow)} icon={Lock} color="amber" />
          <Kpi
            label="Users (Sellers / Buyers)"
            value={`${sellerCount} / ${buyerCount}`}
            icon={UsersIcon}
            color="blue"
          />
          <Kpi
            label="Dispute Rate"
            value={`${disputeRate.toFixed(1)}%`}
            icon={AlertTriangle}
            color={disputeRate > 10 ? "rose" : "amber"}
          />
        </div>
      </div>

      <section>
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <ShieldCheck className="h-4 w-4 text-amber-500" />
          Pending Financial Approvals
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Above the dual-approval threshold — a different admin must approve with a fresh
          authenticator code before these execute.
        </p>
        <div className="mt-3 space-y-3">
          {pendingApprovals.length === 0 && (
            <p className="text-sm text-slate-500">No pending approvals.</p>
          )}
          {pendingApprovals.map((a) => (
            <PendingApprovalCard key={a.id} approval={a} />
          ))}
        </div>
      </section>

      <section>
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <AlertTriangle className="h-4 w-4 text-rose-500" />
          Open Disputes
        </h2>
        <div className="mt-3 space-y-4">
          {disputedOrders.length === 0 && (
            <p className="text-sm text-slate-500">No open disputes.</p>
          )}
          {disputedOrders.map((order) => (
            <DisputeCard key={order.reference} {...order} />
          ))}
        </div>
      </section>

      <section>
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <BadgeCheck className="h-4 w-4 text-indigo-500" />
          Pending KYC Reviews
        </h2>
        <div className="mt-3 space-y-2">
          {pendingKyc.length === 0 && (
            <p className="text-sm text-slate-500">No pending KYC submissions.</p>
          )}
          {pendingKyc.map((u) => (
            <Link
              key={u.id}
              href={`/dashboard/admin/users/${u.id}`}
              className="flex items-center justify-between gap-2 rounded-lg bg-indigo-50 px-3 py-2.5 text-xs ring-1 ring-inset ring-indigo-100 hover:bg-indigo-100"
            >
              <span className="font-medium text-indigo-800">
                {u.businessName || u.fullName}
              </span>
              <span className="text-indigo-600">
                {u.kycIdType} · Tier {u.kycIdType === "CAC" ? 3 : 2} request
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section>
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <Wallet className="h-4 w-4 text-amber-500" />
          Pending Manual Payouts
        </h2>
        <div className="mt-3 space-y-3">
          {pendingPayoutsSerialized.length === 0 && (
            <p className="text-sm text-slate-500">No pending manual payouts.</p>
          )}
          {pendingPayoutsSerialized.map((p) => (
            <PayoutRequestCard key={p.id} {...p} />
          ))}
        </div>
      </section>

      <section>
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <Receipt className="h-4 w-4 text-emerald-500" />
          Completed Payouts History
        </h2>
        <div className="mt-3 space-y-2">
          {paidPayoutsSerialized.length === 0 && (
            <p className="text-sm text-slate-500">No completed manual payouts yet.</p>
          )}
          {paidPayoutsSerialized.map((p) => (
            <PayoutRequestCard key={p.id} {...p} />
          ))}
        </div>
      </section>

      <section>
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <Banknote className="h-4 w-4 text-amber-500" />
          Pending Buyer Refunds
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Paystack&apos;s automatic refund failed for these — settle manually
          to the buyer&apos;s verified checkout bank details below, then mark paid.
        </p>
        <div className="mt-3 space-y-3">
          {pendingRefundsSerialized.length === 0 && (
            <p className="text-sm text-slate-500">No pending manual refunds.</p>
          )}
          {pendingRefundsSerialized.map((r) => (
            <RefundRequestCard key={r.reference} {...r} />
          ))}
        </div>
      </section>

      <section>
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <Receipt className="h-4 w-4 text-emerald-500" />
          Completed Refunds History
        </h2>
        <div className="mt-3 space-y-2">
          {paidRefundsSerialized.length === 0 && (
            <p className="text-sm text-slate-500">No completed manual refunds yet.</p>
          )}
          {paidRefundsSerialized.map((r) => (
            <RefundRequestCard key={r.reference} {...r} />
          ))}
        </div>
      </section>
    </div>
  );
}
