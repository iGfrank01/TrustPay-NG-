import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

/**
 * Safety net for a narrow but real gap: every buyer-favor dispute resolution
 * (resolveDisputeForBuyer, forceRefundFunds, the mutual-refund action) flips
 * status to REFUNDED in its own transaction FIRST, then calls Paystack's
 * refund API, then — only if that call throws — records refundStatus:
 * "PENDING_MANUAL" so admin can see it in the payout queue. A caught
 * exception is covered. A hard process kill between those two steps (a
 * serverless timeout, an OOM, a deploy cutting the function off mid-flight)
 * is not: the order is left REFUNDED with refundStatus still null, and
 * nothing else ever looks at it again. This sweep finds exactly that state —
 * REFUNDED long enough ago that any in-flight request has long since
 * finished one way or the other — and queues it for manual review rather
 * than leaving it silently unconfirmed. It never calls Paystack itself: we
 * have no reliable record of whether the original refund call ran, so
 * guessing either way (assume paid / retry blindly) is the unsafe move;
 * only a human checking Paystack's own dashboard can resolve it safely.
 */
const STALE_AFTER_MS = 10 * 60 * 1000;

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
      data: {
        refundStatus: "PENDING_MANUAL",
        refundAmount: transaction.totalPaid,
      },
    });
    if (result.count === 1) flagged.push(transaction.reference);
  }

  return NextResponse.json({ checked: stale.length, flagged });
}

export async function POST(req: Request) {
  return runReconciliation(req.headers.get("authorization"));
}

export async function GET(req: Request) {
  return runReconciliation(req.headers.get("authorization"));
}
