import type { Prisma, EscrowTransaction } from "@prisma/client";
import { generateDeliveryOtp } from "@/lib/otp";
import { splitFee } from "@/lib/escrow";

/**
 * Core escrow state transitions (Flows B–D), each taking a Prisma transaction
 * client so the caller controls atomicity and can add its own checks
 * (ownership, idempotency records, etc.) inside the same transaction.
 */

export class EscrowFlowError extends Error {}

/**
 * The portion of itemAmount actually sitting in escrow and payable to the
 * seller on release. In FULL mode (depositPercent 100) this is itemAmount
 * itself; in DEPOSIT mode it's the snapshot deposit % of itemAmount — the
 * remaining balance was paid directly to the seller on delivery and never
 * touched escrow, so it must never be paid out again here.
 */
function escrowedItemAmount(transaction: EscrowTransaction) {
  if (transaction.paymentMode !== "DEPOSIT") return transaction.itemAmount;
  return transaction.itemAmount.mul(transaction.depositPercent).div(100);
}

/** Flow B: payment confirmed -> FUNDED, buyer's delivery OTP is generated. */
export async function markFunded(
  tx: Prisma.TransactionClient,
  transaction: EscrowTransaction
): Promise<EscrowTransaction> {
  if (transaction.status !== "PENDING_PAYMENT") return transaction; // idempotent no-op

  const deliveryOtp = generateDeliveryOtp();
  return tx.escrowTransaction.update({
    where: { id: transaction.id },
    data: { status: "FUNDED", fundedAt: new Date(), deliveryOtp },
  });
}

/** Flow C (part 1): seller ships -> DISPATCHED, proof attached. */
export async function markDispatched(
  tx: Prisma.TransactionClient,
  transaction: EscrowTransaction,
  dispatchProofUrl: string
): Promise<EscrowTransaction> {
  if (transaction.status !== "FUNDED") {
    throw new EscrowFlowError(
      `Cannot mark dispatched from status ${transaction.status}`
    );
  }

  return tx.escrowTransaction.update({
    where: { id: transaction.id },
    data: { status: "DISPATCHED", dispatchedAt: new Date(), dispatchProofUrl },
  });
}

/** Flow C (part 2): rider/seller enters the buyer's OTP -> inspection window starts.
 *  `autoReleaseHours` comes from PlatformConfig at the call site — never hardcode it here. */
export async function verifyDelivery(
  tx: Prisma.TransactionClient,
  transaction: EscrowTransaction,
  otp: string,
  autoReleaseHours: number
): Promise<EscrowTransaction> {
  if (transaction.status !== "DISPATCHED") {
    throw new EscrowFlowError(
      `Cannot verify delivery from status ${transaction.status}`
    );
  }
  if (otp !== transaction.deliveryOtp) {
    throw new EscrowFlowError("Incorrect delivery code");
  }

  const deliveredAt = new Date();
  const autoReleaseAt = new Date(
    deliveredAt.getTime() + autoReleaseHours * 60 * 60 * 1000
  );

  return tx.escrowTransaction.update({
    where: { id: transaction.id },
    data: { status: "DELIVERED_PENDING", deliveredAt, autoReleaseAt },
  });
}

/**
 * Flow C (1-tap handshake): buyer self-confirms receipt directly from
 * /pay/[reference] while DISPATCHED — no OTP retyping, no 24h wait. Records
 * who/when so the seller's later claim is auditable, but does NOT move money
 * itself; the seller still has to tap "Release Funds Now" to actually claim.
 */
export async function buyerAuthorizeReceipt(
  tx: Prisma.TransactionClient,
  transaction: EscrowTransaction,
  ip: string | null,
  buyerProofUrl: string | null
): Promise<EscrowTransaction> {
  if (transaction.buyerAuthorizedAt) return transaction; // idempotent no-op
  if (transaction.status !== "DISPATCHED") {
    throw new EscrowFlowError(
      `Cannot authorize receipt from status ${transaction.status}`
    );
  }

  return tx.escrowTransaction.update({
    where: { id: transaction.id },
    data: { buyerAuthorizedAt: new Date(), buyerAuthorizedIp: ip, buyerProofUrl },
  });
}

/**
 * Flow D (1-tap handshake): seller claims funds the instant the buyer has
 * self-authorized receipt — bypasses DELIVERED_PENDING and its 24h window
 * entirely, since the buyer has already told us they inspected the item.
 */
export async function claimAuthorizedRelease(
  tx: Prisma.TransactionClient,
  transaction: EscrowTransaction
): Promise<EscrowTransaction> {
  if (transaction.status !== "DISPATCHED" || !transaction.buyerAuthorizedAt) {
    throw new EscrowFlowError(
      `Cannot claim authorized release from status ${transaction.status}`
    );
  }

  const { sellerShare } = splitFee(transaction.escrowFee, transaction.feePayer);
  const payout = escrowedItemAmount(transaction)
    .add(transaction.deliveryFee)
    .sub(sellerShare);

  const seller = await tx.user.update({
    where: { id: transaction.sellerId },
    data: { walletBalance: { increment: payout } },
  });

  await tx.ledgerEntry.create({
    data: {
      userId: transaction.sellerId,
      transactionId: transaction.id,
      type: "CREDIT",
      amount: payout,
      balanceAfter: seller.walletBalance,
      description: `Escrow release (buyer-authorized, instant claim) for ${transaction.reference}`,
    },
  });

  return tx.escrowTransaction.update({
    where: { id: transaction.id },
    data: { status: "COMPLETED", completedAt: new Date() },
  });
}

/** Flow D: buyer confirms, or the 24h timer expires -> funds land in seller's wallet. */
export async function releaseFunds(
  tx: Prisma.TransactionClient,
  transaction: EscrowTransaction
): Promise<EscrowTransaction> {
  if (transaction.status !== "DELIVERED_PENDING") {
    throw new EscrowFlowError(
      `Cannot release funds from status ${transaction.status}`
    );
  }

  const { sellerShare } = splitFee(transaction.escrowFee, transaction.feePayer);
  const payout = escrowedItemAmount(transaction)
    .add(transaction.deliveryFee)
    .sub(sellerShare);

  const seller = await tx.user.update({
    where: { id: transaction.sellerId },
    data: { walletBalance: { increment: payout } },
  });

  await tx.ledgerEntry.create({
    data: {
      userId: transaction.sellerId,
      transactionId: transaction.id,
      type: "CREDIT",
      amount: payout,
      balanceAfter: seller.walletBalance,
      description: `Escrow release for ${transaction.reference}`,
    },
  });

  return tx.escrowTransaction.update({
    where: { id: transaction.id },
    data: { status: "COMPLETED", completedAt: new Date() },
  });
}

// ---------------------------------------------------------------------------
// Flow E: Disputes
// ---------------------------------------------------------------------------

const DISPUTABLE_STATUSES: EscrowTransaction["status"][] = [
  "FUNDED",
  "DISPATCHED",
  "DELIVERED_PENDING",
];

/**
 * Buyer reports a problem -> freezes the funds. Openable any time after
 * payment and before release (FUNDED: never shipped; DISPATCHED: in
 * transit, or authorized-but-not-yet-claimed; DELIVERED_PENDING: during the
 * post-handover inspection window, where the autoReleaseAt expiry still
 * applies — FUNDED/DISPATCHED orders have no autoReleaseAt yet).
 */
export async function raiseDispute(
  tx: Prisma.TransactionClient,
  transaction: EscrowTransaction,
  input: { reason: string; description: string; evidenceUrls: string[] }
): Promise<EscrowTransaction> {
  if (!DISPUTABLE_STATUSES.includes(transaction.status)) {
    throw new EscrowFlowError(
      `Cannot open a dispute from status ${transaction.status}`
    );
  }
  if (
    transaction.status === "DELIVERED_PENDING" &&
    (!transaction.autoReleaseAt || new Date() >= transaction.autoReleaseAt)
  ) {
    throw new EscrowFlowError("The inspection window has closed");
  }

  await tx.dispute.create({
    data: {
      transactionId: transaction.id,
      reason: input.reason,
      description: input.description,
      evidenceUrls: input.evidenceUrls,
    },
  });

  return tx.escrowTransaction.update({
    where: { id: transaction.id },
    data: { status: "DISPUTED" },
  });
}

/**
 * Admin resolves in the seller's favor (Nigerian PoD protection rule): the
 * item matched but the buyer refused delivery or wasn't available, so the
 * seller still gets the delivery fee for the completed logistics leg, and
 * only the item price is refunded to the buyer.
 */
export async function resolveDisputeForSeller(
  tx: Prisma.TransactionClient,
  transaction: EscrowTransaction,
  adminNotes: string
): Promise<EscrowTransaction> {
  if (transaction.status !== "DISPUTED") {
    throw new EscrowFlowError(`Cannot resolve from status ${transaction.status}`);
  }

  const seller = await tx.user.update({
    where: { id: transaction.sellerId },
    data: { walletBalance: { increment: transaction.deliveryFee } },
  });

  await tx.ledgerEntry.create({
    data: {
      userId: transaction.sellerId,
      transactionId: transaction.id,
      type: "CREDIT",
      amount: transaction.deliveryFee,
      balanceAfter: seller.walletBalance,
      description: `PoD protection payout (delivery fee) for ${transaction.reference}`,
    },
  });

  await tx.dispute.update({
    where: { transactionId: transaction.id },
    data: { status: "RESOLVED_SELLER", adminNotes },
  });

  return tx.escrowTransaction.update({
    where: { id: transaction.id },
    data: { status: "COMPLETED", completedAt: new Date() },
  });
}

/**
 * Admin resolves fully in the seller's favor: the evidence shows the item
 * was correct and the dispute unfounded, so the seller gets the same full
 * payout a normal buyer confirmation would have given.
 */
export async function resolveDisputeReleaseToSeller(
  tx: Prisma.TransactionClient,
  transaction: EscrowTransaction,
  adminNotes: string
): Promise<EscrowTransaction> {
  if (transaction.status !== "DISPUTED") {
    throw new EscrowFlowError(`Cannot resolve from status ${transaction.status}`);
  }

  const { sellerShare } = splitFee(transaction.escrowFee, transaction.feePayer);
  const payout = escrowedItemAmount(transaction)
    .add(transaction.deliveryFee)
    .sub(sellerShare);

  const seller = await tx.user.update({
    where: { id: transaction.sellerId },
    data: { walletBalance: { increment: payout } },
  });

  await tx.ledgerEntry.create({
    data: {
      userId: transaction.sellerId,
      transactionId: transaction.id,
      type: "CREDIT",
      amount: payout,
      balanceAfter: seller.walletBalance,
      description: `Dispute resolved for seller (full release) for ${transaction.reference}`,
    },
  });

  await tx.dispute.update({
    where: { transactionId: transaction.id },
    data: { status: "RESOLVED_SELLER_FULL", adminNotes },
  });

  return tx.escrowTransaction.update({
    where: { id: transaction.id },
    data: { status: "COMPLETED", completedAt: new Date() },
  });
}

const FORCE_RELEASABLE_STATUSES: EscrowTransaction["status"][] = [
  "FUNDED",
  "DISPATCHED",
  "DELIVERED_PENDING",
];

/**
 * Admin override for a stuck order (Tab 3's "Force Release"): pays the
 * seller the same amount a normal buyer confirmation would have, from any
 * non-terminal status — not just DELIVERED_PENDING.
 */
export async function forceReleaseFunds(
  tx: Prisma.TransactionClient,
  transaction: EscrowTransaction,
  adminNotes: string
): Promise<EscrowTransaction> {
  if (!FORCE_RELEASABLE_STATUSES.includes(transaction.status)) {
    throw new EscrowFlowError(
      `Cannot force-release from status ${transaction.status}`
    );
  }

  const { sellerShare } = splitFee(transaction.escrowFee, transaction.feePayer);
  const payout = escrowedItemAmount(transaction)
    .add(transaction.deliveryFee)
    .sub(sellerShare);

  const seller = await tx.user.update({
    where: { id: transaction.sellerId },
    data: { walletBalance: { increment: payout } },
  });

  await tx.ledgerEntry.create({
    data: {
      userId: transaction.sellerId,
      transactionId: transaction.id,
      type: "CREDIT",
      amount: payout,
      balanceAfter: seller.walletBalance,
      description: `Admin force-release for ${transaction.reference}: ${adminNotes}`,
    },
  });

  return tx.escrowTransaction.update({
    where: { id: transaction.id },
    data: { status: "COMPLETED", completedAt: new Date() },
  });
}

const FORCE_REFUNDABLE_STATUSES: EscrowTransaction["status"][] = [
  "FUNDED",
  "DISPATCHED",
  "DELIVERED_PENDING",
  "DISPUTED",
];

/** Admin override for a stuck order (Tab 3's "Force Refund"): buyer gets a full refund, seller gets nothing. */
export async function forceRefundFunds(
  tx: Prisma.TransactionClient,
  transaction: EscrowTransaction,
  adminNotes: string
): Promise<EscrowTransaction> {
  if (!FORCE_REFUNDABLE_STATUSES.includes(transaction.status)) {
    throw new EscrowFlowError(
      `Cannot force-refund from status ${transaction.status}`
    );
  }

  if (transaction.status === "DISPUTED") {
    await tx.dispute.update({
      where: { transactionId: transaction.id },
      data: { status: "RESOLVED_BUYER", adminNotes: `Force refund: ${adminNotes}` },
    });
  }

  return tx.escrowTransaction.update({
    where: { id: transaction.id },
    data: { status: "REFUNDED" },
  });
}

/** Admin resolves in the buyer's favor: item was wrong/damaged -> full refund. */
export async function resolveDisputeForBuyer(
  tx: Prisma.TransactionClient,
  transaction: EscrowTransaction,
  adminNotes: string
): Promise<EscrowTransaction> {
  if (transaction.status !== "DISPUTED") {
    throw new EscrowFlowError(`Cannot resolve from status ${transaction.status}`);
  }

  await tx.dispute.update({
    where: { transactionId: transaction.id },
    data: { status: "RESOLVED_BUYER", adminNotes },
  });

  return tx.escrowTransaction.update({
    where: { id: transaction.id },
    data: { status: "REFUNDED" },
  });
}
