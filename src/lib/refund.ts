import type { Prisma } from "@prisma/client";

/**
 * Queues a manual, buyer-bank-routed refund for an admin to settle
 * out-of-band — used whenever Paystack's automatic card refund
 * (refundTransaction) has failed, so a buyer-favor resolution (admin
 * arbitration or a mutual buyer/seller settlement) never silently leaves
 * the buyer unpaid.
 */
export async function queueManualRefund(
  tx: Prisma.TransactionClient,
  transactionId: string,
  amount: Prisma.Decimal
): Promise<void> {
  await tx.escrowTransaction.update({
    where: { id: transactionId },
    data: { refundStatus: "PENDING_MANUAL", refundAmount: amount },
  });
}
