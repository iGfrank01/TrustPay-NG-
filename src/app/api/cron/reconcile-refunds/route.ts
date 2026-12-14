import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  verifyTransferStatus,
  findRefundByReference,
  STARTER_BUSINESS_REJECTION,
} from "@/lib/paystack";
import { verifyPaymentOnRedirect } from "@/lib/verify-redirect";
import {
  markRefundOutcome,
  queueManualRefund,
  refundReferenceFor,
} from "@/lib/refund";
import { expireStaleApprovals } from "@/lib/dualApproval";

/**
 * Full Paystack reconciliation sweep — compares internal records against
 * Paystack's own API for every money-movement state that can be left
 * ambiguous by a crash, a dropped webhook, or a response Paystack itself
 * hadn't finished confirming. Every branch below only ever acts on a
 * CONFIRMED provider outcome (success, failed, reversed, processed) or
 * leaves the record queued for a human — it never assumes an outcome from
 * silence or from the shape of our own earlier error.
 */
const STALE_AFTER_MS = 10 * 60 * 1000;

/** Section 1: dispute-refund crash gap — status flipped to REFUNDED but the
 *  process was killed before the Paystack call (or the try/catch around it)
 *  ever ran, so refundStatus is still null. Never calls Paystack: we have no
 *  reliable record of whether the original call ran at all, so only a human
 *  checking Paystack's dashboard can resolve this safely. */
async function reconcileCrashedRefunds() {
  const stale = await prisma.escrowTransaction.findMany({
    where: {
      status: "REFUNDED",
      refundStatus: null,
      updatedAt: { lte: new Date(Date.now() - STALE_AFTER_MS) },
    },
    select: { id: true, reference: true, totalPaid: true },
  });

  const flagged: string[] = [];
  for (const transaction of stale) {
    const result = await prisma.escrowTransaction.updateMany({
      where: { id: transaction.id, status: "REFUNDED", refundStatus: null },
      data: { refundStatus: "PENDING_MANUAL", refundAmount: transaction.totalPaid },
    });
    if (result.count === 1) flagged.push(transaction.reference);
  }
  return { checked: stale.length, flagged };
}

/** Section 2: refunds left REFUND_PENDING (decided but the Paystack call may
 *  never have fired) or REFUND_SUBMITTED (Paystack accepted it but hadn't
 *  confirmed "processed" yet) past the staleness window. Looks each one up
 *  by its deterministic reference (refundReferenceFor) and applies the real
 *  outcome; a reference Paystack has never heard of after this long means
 *  the call itself likely never went out, so it's queued for manual review
 *  rather than retried blindly. */
async function reconcileUnconfirmedRefunds() {
  const stale = await prisma.escrowTransaction.findMany({
    where: {
      refundStatus: { in: ["REFUND_PENDING", "REFUND_SUBMITTED"] },
      updatedAt: { lte: new Date(Date.now() - STALE_AFTER_MS) },
    },
    select: { id: true, reference: true, refundAmount: true, totalPaid: true },
  });

  const resolved: Array<{ reference: string; outcome: string }> = [];
  for (const transaction of stale) {
    const amount = transaction.refundAmount ?? transaction.totalPaid;
    const ref = refundReferenceFor(transaction);
    let found: Awaited<ReturnType<typeof findRefundByReference>> = null;
    try {
      found = await findRefundByReference(ref);
    } catch (err) {
      console.error(`[reconcile] Could not look up refund ${ref}`, err);
      continue;
    }

    if (found) {
      await prisma.$transaction((tx) =>
        markRefundOutcome(tx, transaction.id, amount, found!.status)
      );
      resolved.push({ reference: transaction.reference, outcome: found.status });
    } else {
      await prisma.$transaction((tx) =>
        queueManualRefund(
          tx,
          transaction.id,
          amount,
          `Reconciliation: Paystack has no record of refund ${ref} after ${STALE_AFTER_MS / 60000} minutes`
        )
      );
      resolved.push({ reference: transaction.reference, outcome: "not_found_queued_manual" });
    }
  }
  return { checked: stale.length, resolved };
}

/** Section 3: withdrawals left PENDING_MANUAL as the transient "awaiting
 *  Paystack transfer outcome" / "unconfirmed transfer outcome" marker
 *  (processWithdrawal, escrow.ts) past the staleness window — NOT the
 *  genuine Starter Business manual-payout queue, which Paystack never has a
 *  record of at all (it's rejected before a transfer object ever exists) and
 *  must stay exactly as it is for an admin to settle out-of-band. */
async function reconcileUnconfirmedPayouts() {
  const candidates = await prisma.payoutRequest.findMany({
    where: {
      status: "PENDING_MANUAL",
      createdAt: { lte: new Date(Date.now() - STALE_AFTER_MS) },
    },
    select: { id: true, sellerId: true, amount: true, reference: true, reason: true },
  });

  const stale = candidates.filter(
    (p) => !p.reason || !STARTER_BUSINESS_REJECTION.test(p.reason)
  );

  const resolved: Array<{ reference: string; outcome: string }> = [];
  for (const payout of stale) {
    let verified: Awaited<ReturnType<typeof verifyTransferStatus>> | null = null;
    try {
      verified = await verifyTransferStatus(payout.reference);
    } catch (err) {
      console.error(`[reconcile] Could not verify transfer ${payout.reference}`, err);
      continue;
    }

    if (verified?.status === "success") {
      await prisma.payoutRequest.update({
        where: { id: payout.id },
        data: { status: "PAID", paidAt: new Date(), reason: "Paystack transfer confirmed via reconciliation" },
      });
      resolved.push({ reference: payout.reference, outcome: "success" });
    } else if (verified?.status === "failed" || verified?.status === "reversed") {
      await prisma.$transaction(async (tx) => {
        const reversed = await tx.user.update({
          where: { id: payout.sellerId },
          data: { walletBalance: { increment: payout.amount } },
        });
        await tx.ledgerEntry.create({
          data: {
            userId: payout.sellerId,
            type: "CREDIT",
            amount: payout.amount,
            balanceAfter: reversed.walletBalance,
            description: `Withdrawal reversal — confirmed failed via reconciliation (${payout.reference})`,
          },
        });
        await tx.payoutRequest.delete({ where: { id: payout.id } });
      });
      resolved.push({ reference: payout.reference, outcome: verified.status });
    }
    // Still pending/unknown after re-checking: leave queued exactly as is.
  }
  return { checked: stale.length, resolved };
}

/**
 * Section 4: escrow orders still PENDING_PAYMENT after the staleness window
 * — the buyer may have paid successfully on Paystack's side while both the
 * webhook and the browser-redirect fallback (verifyPaymentOnRedirect) never
 * ran (closed the tab, webhook never delivered). Reuses the exact same
 * verify-then-fund path the redirect fallback uses, so funding here is just
 * as safe and idempotent as it is there.
 */
async function reconcileUnfundedOrders() {
  const stale = await prisma.escrowTransaction.findMany({
    where: {
      status: "PENDING_PAYMENT",
      updatedAt: { lte: new Date(Date.now() - STALE_AFTER_MS) },
    },
    include: { seller: true, dispute: { include: { messages: true } } },
  });

  const funded: string[] = [];
  for (const transaction of stale) {
    const result = await verifyPaymentOnRedirect(transaction);
    if (result.status === "FUNDED") funded.push(transaction.reference);
  }
  return { checked: stale.length, funded };
}

async function runReconciliation(authHeader: string | null) {
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 500 });
  }
  const presented = Buffer.from(authHeader ?? "");
  const required = Buffer.from(`Bearer ${expected}`);
  if (presented.length !== required.length || !timingSafeEqual(presented, required)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [crashedRefunds, unconfirmedRefunds, unconfirmedPayouts, unfundedOrders, expiredApprovals] =
    await Promise.all([
      reconcileCrashedRefunds(),
      reconcileUnconfirmedRefunds(),
      reconcileUnconfirmedPayouts(),
      reconcileUnfundedOrders(),
      // Section 5: dual-approval requests nobody acted on in time — a
      // forgotten FORCE_RELEASE/FORCE_REFUND/WALLET_ADJUSTMENT/payout
      // approval must never remain executable indefinitely.
      expireStaleApprovals(prisma),
    ]);

  return NextResponse.json({
    crashedRefunds,
    unconfirmedRefunds,
    unconfirmedPayouts,
    unfundedOrders,
    expiredApprovals,
  });
}

export async function POST(req: Request) {
  return runReconciliation(req.headers.get("authorization"));
}

export async function GET(req: Request) {
  return runReconciliation(req.headers.get("authorization"));
}
