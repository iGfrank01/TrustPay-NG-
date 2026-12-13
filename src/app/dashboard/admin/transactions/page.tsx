import { prisma } from "@/lib/prisma";
import { TransactionsList } from "./TransactionsList";
import type { TransactionView } from "../TransactionRow";

export default async function AdminTransactionsPage() {
  const transactions = await prisma.escrowTransaction.findMany({
    include: { seller: true, buyer: true, dispute: true },
    orderBy: { createdAt: "desc" },
  });

  const transactionsSerialized: TransactionView[] = transactions.map((t) => ({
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
    buyerBankName: t.buyerBankName,
    buyerAccountNumber: t.buyerAccountNumber,
    buyerAccountName: t.buyerAccountName,
    refundStatus: t.refundStatus,
    refundAmount: t.refundAmount?.toString() ?? null,
  }));

  return (
    <div className="mx-auto w-full max-w-5xl">
      <h1 className="text-xl font-semibold text-slate-900">All Transactions</h1>
      <div className="mt-4">
        <TransactionsList transactions={transactionsSerialized} />
      </div>
    </div>
  );
}
