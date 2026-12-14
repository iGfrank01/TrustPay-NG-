import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { formatNaira } from "@/lib/money";
import { getSignedProofUrl } from "@/lib/supabase";
import { decryptSecret } from "@/lib/secretCodec";
import { StatusBadge } from "@/components/StatusBadge";
import { UserRow, type LedgerEntryView } from "../../UserRow";
import KycReviewCard from "./KycReviewCard";

export default async function AdminUserDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const user = await prisma.user.findUnique({ where: { id } });
  if (!user || user.role === "ADMIN") notFound();

  const [sales, purchases, ledger, invitedCount] = await Promise.all([
    prisma.escrowTransaction.findMany({
      where: { sellerId: id },
      include: { dispute: true },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.escrowTransaction.findMany({
      where: { buyerId: id },
      include: { dispute: true },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.ledgerEntry.findMany({
      where: { userId: id },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    prisma.user.count({ where: { referredById: id } }),
  ]);

  const orders = [...sales, ...purchases].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
  );
  const disputeHistory = orders.filter((o) => o.dispute);

  // KYC documents (NIN/BVN/CAC IDs) are the most sensitive file category in
  // the bucket — only ever signed here, on an admin-only page.
  const kycDocumentUrl = await getSignedProofUrl(user.kycDocumentUrl);

  const ledgerView: LedgerEntryView[] = ledger.map((e) => ({
    id: e.id,
    type: e.type,
    amount: e.amount.toString(),
    balanceAfter: e.balanceAfter.toString(),
    description: e.description,
    createdAt: e.createdAt.toISOString(),
  }));

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <Link
        href="/dashboard/admin/users"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-700"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Users
      </Link>

      <UserRow
        user={{
          id: user.id,
          fullName: user.fullName,
          businessName: user.businessName,
          email: user.email,
          phone: user.phone,
          role: user.role,
          bankCode: user.bankCode,
          accountNumber: user.accountNumber,
          accountName: user.accountName,
          walletBalance: user.walletBalance.toString(),
          isSuspended: user.isSuspended,
          suspendedReason: user.suspendedReason,
          isVerifiedVendor: user.isVerifiedVendor,
          customFeePercent: user.customFeePercent,
          orderCount: sales.length + purchases.length,
          disputeCount: disputeHistory.length,
          ledger: ledgerView,
        }}
      />

      {user.role === "SELLER" && (
        <KycReviewCard
          userId={user.id}
          kycTier={user.kycTier}
          kycStatus={user.kycStatus}
          kycIdType={user.kycIdType}
          kycIdNumber={decryptSecret(user.kycIdNumberEncrypted) ?? user.kycIdNumber}
          kycDocumentUrl={kycDocumentUrl}
          kycSubmittedAt={user.kycSubmittedAt?.toISOString() ?? null}
        />
      )}

      {user.role === "SELLER" && (
        <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5 sm:p-5">
          <h2 className="text-sm font-semibold text-slate-900">Referral Stats</h2>
          <p className="mt-2 text-sm text-slate-600">
            {user.referralCode ? (
              <>
                Referral code <span className="font-mono">{user.referralCode}</span> ·{" "}
                {invitedCount} vendor{invitedCount === 1 ? "" : "s"} invited
              </>
            ) : (
              "No referral code generated yet."
            )}
          </p>
        </section>
      )}

      <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5 sm:p-5">
        <h2 className="text-sm font-semibold text-slate-900">Order History</h2>
        <div className="mt-3 space-y-2">
          {orders.length === 0 && (
            <p className="text-sm text-slate-500">No orders yet.</p>
          )}
          {orders.map((o) => (
            <div
              key={o.id}
              className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs"
            >
              <div className="min-w-0">
                <p className="truncate font-medium text-slate-700">{o.title}</p>
                <p className="text-slate-400">{o.reference}</p>
              </div>
              <div className="shrink-0 text-right">
                <StatusBadge status={o.status} />
                <p className="mt-1 text-slate-600">{formatNaira(o.totalPaid)}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5 sm:p-5">
        <h2 className="text-sm font-semibold text-slate-900">Dispute History</h2>
        <div className="mt-3 space-y-2">
          {disputeHistory.length === 0 && (
            <p className="text-sm text-slate-500">No disputes on record.</p>
          )}
          {disputeHistory.map((o) => (
            <div key={o.id} className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
              <span className="font-medium">{o.reference}</span> — {o.dispute?.reason}:{" "}
              {o.dispute?.description} ({o.dispute?.status})
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
