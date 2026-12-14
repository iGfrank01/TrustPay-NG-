import "server-only";
import type { Prisma, ApprovalActionType, FinancialApproval } from "@prisma/client";
import { prisma } from "./prisma";
import { getPlatformConfig } from "./config";
import { koboToNaira } from "./money";

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * Two-person approval for sensitive financial actions (force-release,
 * force-refund, large wallet adjustments, manual payout approval). One
 * admin initiates; a DIFFERENT admin must approve — with a fresh MFA code
 * checked by the caller — before the action's actual effect ever runs.
 * Every status transition below is a single conditional `updateMany`, so a
 * race between two approvers, a retry, or an approval attempted after
 * expiry/cancellation can never execute the action twice or incorrectly.
 */

export async function amountRequiresDualApproval(amountNaira: number): Promise<boolean> {
  const config = await getPlatformConfig();
  return amountNaira >= koboToNaira(config.dualApprovalThresholdKobo);
}

export interface InitiateApprovalInput {
  actionType: ApprovalActionType;
  targetType: string;
  targetId: string;
  payload: Record<string, unknown>;
  amount: number;
  reason: string;
  initiatorId: string;
}

export async function initiateFinancialApproval(
  db: Db,
  input: InitiateApprovalInput
): Promise<FinancialApproval> {
  const config = await getPlatformConfig();
  const expiresAt = new Date(Date.now() + config.dualApprovalExpiryHours * 60 * 60 * 1000);
  return db.financialApproval.create({
    data: {
      actionType: input.actionType,
      targetType: input.targetType,
      targetId: input.targetId,
      payload: input.payload as Prisma.InputJsonValue,
      amount: input.amount,
      reason: input.reason,
      initiatorId: input.initiatorId,
      expiresAt,
    },
  });
}

/**
 * Atomically claims a PENDING approval: the approver must differ from the
 * initiator, and the request must not have expired. This can only ever
 * succeed once per request (a single conditional updateMany), so two
 * concurrent approval attempts — or a retry by a second admin — can never
 * both win. If the effect that runs after claiming fails (e.g. the Paystack
 * call inside performForceRefund, which can't live inside a DB
 * transaction), the SAME approver may call this again to resume: a request
 * already APPROVED by this exact approverId is returned as-is rather than
 * re-claimed, so execution can be retried without a second admin's input
 * and without ever allowing a *different* admin to take over mid-flight.
 */
export async function claimApprovalForExecution(
  db: Db,
  approvalId: string,
  approverId: string
): Promise<FinancialApproval> {
  const now = new Date();
  const claim = await db.financialApproval.updateMany({
    where: {
      id: approvalId,
      status: "PENDING",
      expiresAt: { gt: now },
      initiatorId: { not: approverId },
    },
    data: { status: "APPROVED", approverId, approvedAt: now },
  });

  if (claim.count === 1) {
    return db.financialApproval.findUniqueOrThrow({ where: { id: approvalId } });
  }

  const existing = await db.financialApproval.findUnique({ where: { id: approvalId } });
  if (!existing) throw new Error("Approval request not found");
  if (existing.status === "APPROVED" && existing.approverId === approverId) {
    return existing; // resuming after a previously failed execution attempt
  }
  if (existing.initiatorId === approverId) {
    throw new Error("You initiated this request — a different admin must approve it");
  }
  if (existing.status === "PENDING" && existing.expiresAt <= now) {
    throw new Error("This approval request has expired");
  }
  throw new Error(`This request is already ${existing.status.toLowerCase()}`);
}

export async function markApprovalExecuted(db: Db, approvalId: string): Promise<void> {
  await db.financialApproval.update({
    where: { id: approvalId },
    data: { status: "EXECUTED", executedAt: new Date() },
  });
}

export async function rejectFinancialApproval(
  db: Db,
  approvalId: string,
  approverId: string,
  note: string
): Promise<void> {
  const result = await db.financialApproval.updateMany({
    where: { id: approvalId, status: "PENDING", initiatorId: { not: approverId } },
    data: { status: "REJECTED", approverId, rejectedAt: new Date(), rejectionNote: note },
  });
  if (result.count !== 1) {
    throw new Error("This request can no longer be rejected");
  }
}

export async function cancelFinancialApproval(
  db: Db,
  approvalId: string,
  initiatorId: string
): Promise<void> {
  const result = await db.financialApproval.updateMany({
    where: { id: approvalId, status: "PENDING", initiatorId },
    data: { status: "REJECTED", rejectedAt: new Date(), rejectionNote: "Cancelled by initiator" },
  });
  if (result.count !== 1) {
    throw new Error("This request can no longer be cancelled");
  }
}

/** Sweeps requests whose expiry has passed without action — called from the
 *  existing reconciliation cron (see docs/OPERATIONS.md) so a forgotten
 *  request can never be approved and executed long after the fact. */
export async function expireStaleApprovals(db: Db): Promise<number> {
  const result = await db.financialApproval.updateMany({
    where: { status: "PENDING", expiresAt: { lte: new Date() } },
    data: { status: "EXPIRED" },
  });
  return result.count;
}
