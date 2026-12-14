import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { findRefundByReference } from "@/lib/paystack";

/**
 * Deterministic refund reference, derived from our own escrow reference
 * rather than letting Paystack generate one — so a retried refund call
 * against the same order can always be looked up afterward (and Paystack's
 * own uniqueness constraint on this field rejects a genuine duplicate
 * attempt outright, instead of silently creating a second refund).
 */
export function refundReferenceFor(transaction: { reference: string }): string {
  return `RF-${transaction.reference}`;
}

/** Paystack enforces refund references as unique; a retried refund call
 *  against a reference that already exists fails with a message to this
 *  effect rather than creating a duplicate — detect that case so the caller
 *  can look the real outcome up instead of assuming the refund never
 *  happened. */
export function isDuplicateRefundReference(message: string): boolean {
  return /duplicate|already exists|has already been used/i.test(message);
}

/**
 * Refund operation lifecycle, stored in EscrowTransaction.refundStatus (a
 * plain string column — no migration needed to add new values to it).
 * Every buyer-favor resolution writes REFUND_PENDING in the SAME
 * transaction that changes the order's own status, so a refund is tracked
 * from the moment it's decided, never only once something goes wrong.
 */
export const REFUND_PENDING = "REFUND_PENDING";
export const REFUND_SUBMITTED = "REFUND_SUBMITTED";
export const REFUND_SUCCESS = "REFUND_SUCCESS";
export const PENDING_MANUAL = "PENDING_MANUAL";
export const PAID = "PAID";

/** Call inside the SAME $transaction as the status change that decides a
 *  refund is owed (resolveDisputeForBuyer, forceRefundFunds, the mutual
 *  settlement path) — before Paystack is ever called. */
export async function markRefundPending(
  tx: Prisma.TransactionClient,
  transactionId: string,
  amount: Prisma.Decimal
): Promise<void> {
  await tx.escrowTransaction.update({
    where: { id: transactionId },
    data: { refundStatus: REFUND_PENDING, refundAmount: amount },
  });
}

/**
 * Call right after Paystack's refund API call returns successfully.
 * Paystack documents exactly four refund statuses (changelog, Dec 2021):
 * pending -> processing -> processed (done), or failed (Paystack itself
 * re-credits our balance when this happens). Only "processed" counts as
 * confirmed success here. "failed" is a confirmed negative outcome, not an
 * ambiguous one — Paystack is telling us the refund will never complete on
 * its own, so it goes straight into the manual-refund queue, same as a
 * thrown refund call. "pending"/"processing"/anything unrecognized is
 * recorded as submitted-but-unconfirmed for a later reconciliation pass to
 * resolve, never guessed at here.
 */
export async function markRefundOutcome(
  tx: Prisma.TransactionClient,
  transactionId: string,
  amount: Prisma.Decimal,
  providerStatus: string
): Promise<void> {
  if (providerStatus === "processed") {
    await tx.escrowTransaction.update({
      where: { id: transactionId },
      data: { refundStatus: REFUND_SUCCESS },
    });
    return;
  }
  if (providerStatus === "failed") {
    await queueManualRefund(
      tx,
      transactionId,
      amount,
      `Paystack reported refund status: failed`
    );
    return;
  }
  await tx.escrowTransaction.update({
    where: { id: transactionId },
    data: { refundStatus: REFUND_SUBMITTED },
  });
}

/**
 * Queues a manual, buyer-bank-routed refund for an admin to settle
 * out-of-band — used whenever Paystack's automatic card refund
 * (refundTransaction) has thrown (rejected, timed out, or any other
 * ambiguous failure), so a buyer-favor resolution never silently leaves
 * the buyer unpaid with no record anyone needs to act on.
 */
export async function queueManualRefund(
  tx: Prisma.TransactionClient,
  transactionId: string,
  amount: Prisma.Decimal,
  reason?: string
): Promise<void> {
  await tx.escrowTransaction.update({
    where: { id: transactionId },
    data: { refundStatus: PENDING_MANUAL, refundAmount: amount },
  });
  if (reason) {
    // Best-effort audit note; refundStatus/refundAmount above are the
    // fields admin's queue actually reads, so this never blocks the queue.
    console.error(`[refund] ${transactionId} queued for manual review: ${reason}`);
  }
}

/**
 * Resolves a refund call that threw when the throw might only mean "this
 * refund already exists on Paystack from an earlier attempt" rather than
 * "the refund never happened" — looks it up by its deterministic reference
 * and applies the same mapping markRefundOutcome would have, instead of
 * reflexively queuing it for manual review. Only falls back to the manual
 * queue once Paystack confirms it has no record of this reference at all.
 */
export async function resolveUnclearRefund(
  transactionId: string,
  refundReference: string,
  amount: Prisma.Decimal,
  context: string
): Promise<void> {
  let found: Awaited<ReturnType<typeof findRefundByReference>> = null;
  try {
    found = await findRefundByReference(refundReference);
  } catch (lookupErr) {
    console.error(`[refund] Could not look up refund ${refundReference}`, lookupErr);
  }

  if (found) {
    await prisma.$transaction((tx) => markRefundOutcome(tx, transactionId, amount, found!.status));
    return;
  }

  await prisma.$transaction((tx) => queueManualRefund(tx, transactionId, amount, context));
}
