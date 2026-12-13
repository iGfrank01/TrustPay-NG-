import { redirect } from "next/navigation";
import { getCurrentAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getPlatformConfig } from "@/lib/config";
import { adminLogoutAction } from "@/app/actions/auth";
import { AdminTabs } from "./AdminTabs";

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

export default async function AdminDashboardPage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/admin/login");

  const config = await getPlatformConfig();

  const [transactions, pendingPayouts, paidPayouts, users, auditLogs] =
    await Promise.all([
      prisma.escrowTransaction.findMany({
        include: { seller: true, buyer: true, dispute: true },
        orderBy: { createdAt: "desc" },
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
      prisma.user.findMany({
        where: { role: { in: ["SELLER", "BUYER"] } },
        orderBy: { createdAt: "desc" },
      }),
      prisma.adminAuditLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
    ]);

  const ledgerEntries = await prisma.ledgerEntry.findMany({
    where: { userId: { in: users.map((u) => u.id) } },
    orderBy: { createdAt: "desc" },
  });

  // --- KPI strip -------------------------------------------------------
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
  const sellerCount = users.filter((u) => u.role === "SELLER").length;
  const buyerCount = users.filter((u) => u.role === "BUYER").length;

  // --- Per-user order/dispute counts, from the same transactions list ---
  const salesCountByUser = new Map<string, number>();
  const purchasesCountByUser = new Map<string, number>();
  const disputeCountByUser = new Map<string, number>();
  for (const t of transactions) {
    salesCountByUser.set(t.sellerId, (salesCountByUser.get(t.sellerId) ?? 0) + 1);
    if (t.buyerId) {
      purchasesCountByUser.set(
        t.buyerId,
        (purchasesCountByUser.get(t.buyerId) ?? 0) + 1
      );
    }
    if (t.dispute) {
      disputeCountByUser.set(t.sellerId, (disputeCountByUser.get(t.sellerId) ?? 0) + 1);
      if (t.buyerId) {
        disputeCountByUser.set(t.buyerId, (disputeCountByUser.get(t.buyerId) ?? 0) + 1);
      }
    }
  }

  const ledgerByUser = new Map<string, typeof ledgerEntries>();
  for (const entry of ledgerEntries) {
    const list = ledgerByUser.get(entry.userId) ?? [];
    if (list.length < 10) list.push(entry); // most-recent 10, for the inline wallet inspector
    ledgerByUser.set(entry.userId, list);
  }

  const usersWithStats = users.map((u) => ({
    id: u.id,
    fullName: u.fullName,
    businessName: u.businessName,
    email: u.email,
    phone: u.phone,
    role: u.role,
    bankCode: u.bankCode,
    accountNumber: u.accountNumber,
    accountName: u.accountName,
    walletBalance: u.walletBalance.toString(),
    isSuspended: u.isSuspended,
    suspendedReason: u.suspendedReason,
    isVerifiedVendor: u.isVerifiedVendor,
    customFeePercent: u.customFeePercent,
    orderCount:
      (salesCountByUser.get(u.id) ?? 0) + (purchasesCountByUser.get(u.id) ?? 0),
    disputeCount: disputeCountByUser.get(u.id) ?? 0,
    ledger: (ledgerByUser.get(u.id) ?? []).map((e) => ({
      id: e.id,
      type: e.type,
      amount: e.amount.toString(),
      balanceAfter: e.balanceAfter.toString(),
      description: e.description,
      createdAt: e.createdAt.toISOString(),
    })),
  }));

  const transactionsSerialized = transactions.map((t) => ({
    id: t.id,
    reference: t.reference,
    title: t.title,
    status: t.status,
    itemAmount: t.itemAmount.toString(),
    deliveryFee: t.deliveryFee.toString(),
    escrowFee: t.escrowFee.toString(),
    totalPaid: t.totalPaid.toString(),
    feePercentApplied: t.feePercentApplied,
    sellerName: t.seller.businessName || t.seller.fullName,
    buyerName: t.buyer?.fullName ?? t.buyerName ?? null,
    hasDispute: Boolean(t.dispute),
    createdAt: t.createdAt.toISOString(),
  }));

  const disputedOrders = transactions
    .filter((t) => t.status === "DISPUTED" && t.dispute)
    .map((order) => ({
      reference: order.reference,
      title: order.title,
      itemAmount: order.itemAmount.toString(),
      deliveryFee: order.deliveryFee.toString(),
      sellerName: order.seller.businessName || order.seller.fullName,
      dispatchProofUrl: order.dispatchProofUrl,
      dispute: {
        reason: order.dispute!.reason,
        description: order.dispute!.description,
        evidenceUrls: order.dispute!.evidenceUrls,
      },
    }));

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

  const adminIds = Array.from(new Set(auditLogs.map((l) => l.adminId)));
  const adminUsers = await prisma.user.findMany({
    where: { id: { in: adminIds } },
    select: { id: true, email: true },
  });
  const adminEmailById = new Map(adminUsers.map((a) => [a.id, a.email]));

  const auditLogsSerialized = auditLogs.map((l) => ({
    id: l.id,
    adminEmail: adminEmailById.get(l.adminId) ?? l.adminId,
    action: l.action,
    targetType: l.targetType,
    targetId: l.targetId,
    previousValue: l.previousValue,
    newValue: l.newValue,
    notes: l.notes,
    createdAt: l.createdAt.toISOString(),
  }));

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element -- static vector logo, next/image's optimizer rejects SVG */}
            <img src="/logo.svg" alt={config.platformName} className="h-7 w-auto" />
            <span className="hidden rounded-full bg-slate-900 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white sm:inline-block">
              Admin Command
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-slate-500 sm:inline">{admin.email}</span>
            <form action={adminLogoutAction}>
              <button className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-200">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <AdminTabs
        kpis={{
          gmv,
          netRevenue,
          activeEscrow,
          sellerCount,
          buyerCount,
          disputeRate,
        }}
        disputedOrders={disputedOrders}
        pendingPayouts={pendingPayoutsSerialized}
        paidPayouts={paidPayoutsSerialized}
        users={usersWithStats}
        transactions={transactionsSerialized}
        config={{
          platformName: config.platformName,
          supportEmail: config.supportEmail,
          supportWhatsApp: config.supportWhatsApp,
          escrowFeePercent: config.escrowFeePercent,
          minEscrowFeeKobo: config.minEscrowFeeKobo,
          maxEscrowFeeKobo: config.maxEscrowFeeKobo,
          minOrderAmountKobo: config.minOrderAmountKobo,
          maxOrderAmountNaira: config.maxOrderAmountNaira,
          minWithdrawalKobo: config.minWithdrawalKobo,
          autoReleaseHours: config.autoReleaseHours,
          payoutSlaHours: config.payoutSlaHours,
          allowNewSignups: config.allowNewSignups,
          payoutsEnabled: config.payoutsEnabled,
          requireBankVerification: config.requireBankVerification,
          announcementBanner: config.announcementBanner,
        }}
        auditLogs={auditLogsSerialized}
      />
      </div>
    </div>
  );
}
