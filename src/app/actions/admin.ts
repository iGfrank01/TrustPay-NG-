"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import type { EscrowTransaction } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin, bumpSessionVersion, createSession } from "@/lib/session";
import {
  resolveDisputeForSeller,
  resolveDisputeReleaseToSeller,
  resolveDisputeForBuyer,
  forceReleaseFunds,
  forceRefundFunds,
  escrowedItemAmount,
} from "@/lib/flows";
import { refundTransaction } from "@/lib/paystack";
import { nairaToKobo, koboToNaira } from "@/lib/money";
import { getPlatformConfig, revalidatePlatformConfig } from "@/lib/config";
import { logAdminAction } from "@/lib/audit";
import { hashPassword, verifyPassword } from "@/lib/password";
import {
  queueManualRefund,
  markRefundPending,
  markRefundOutcome,
  refundReferenceFor,
  isDuplicateRefundReference,
  resolveUnclearRefund,
} from "@/lib/refund";
import { assertAdminCan, effectiveAdminRole } from "@/lib/adminRoles";
import {
  amountRequiresDualApproval,
  initiateFinancialApproval,
  claimApprovalForExecution,
  markApprovalExecuted,
  rejectFinancialApproval,
  cancelFinancialApproval,
} from "@/lib/dualApproval";
import { verifyTotpCode, decryptMfaSecret, checkMfaRateLimit } from "@/lib/mfa";

export interface ResolveDisputeState {
  error?: string;
  success?: boolean;
  /** Set instead of success/error when the order's value crossed the
   *  dual-approval threshold: nothing executed yet, a second admin must
   *  approve it from the Pending Approvals panel. */
  pendingApproval?: boolean;
}

const notesSchema = z.object({
  reference: z.string(),
  adminNotes: z.string().min(3, "Add a short note explaining the decision"),
});

/**
 * Nigerian PoD protection rule: the item matched the listing but the buyer
 * refused it or wasn't available, so the seller keeps the delivery fee and
 * only the item price goes back to the buyer. The Paystack refund is
 * best-effort — in dev (simulated payments never hit Paystack for real) it
 * will fail, but the escrow's own ledger is the source of truth either way,
 * so that failure shouldn't block the resolution.
 */
/** The actual effect of PoD-protection dispute resolution — see
 *  performForceRelease's doc comment for why actingAdminId can differ from
 *  whoever initiated this (a dual-approval approver). */
async function performResolveDisputeForSeller(
  actingAdminId: string,
  transaction: EscrowTransaction,
  adminNotes: string
): Promise<void> {
  // PoD protection only refunds the item price — the seller keeps the
  // delivery fee for the completed logistics leg. In DEPOSIT mode the buyer
  // never paid the full itemAmount into escrow in the first place (only
  // depositPercent% of it did), so the refund — and the manual-refund
  // fallback amount — must use the same escrowed-amount snapshot flows.ts
  // uses for payouts, not the raw item price, or this would try to refund
  // more than Paystack ever actually collected on this transaction.
  const refundableAmount = escrowedItemAmount(transaction);

  // Status change and refundStatus=REFUND_PENDING commit together, before
  // Paystack is ever called, so a crash right after this point still leaves
  // a REFUND_PENDING trace instead of no record at all.
  await prisma.$transaction(async (tx) => {
    await resolveDisputeForSeller(tx, transaction, adminNotes);
    await markRefundPending(tx, transaction.id, refundableAmount);
    await logAdminAction(tx, {
      adminId: actingAdminId,
      action: "RESOLVE_DISPUTE_POD_PROTECTION",
      targetType: "EscrowTransaction",
      targetId: transaction.id,
      previousValue: { status: transaction.status },
      newValue: { status: "COMPLETED" },
      notes: adminNotes,
    });
  });

  const refundRef = refundReferenceFor(transaction);
  try {
    const result = await refundTransaction(
      transaction.paystackReference ?? transaction.reference,
      refundRef,
      nairaToKobo(refundableAmount)
    );
    await prisma.$transaction((tx) =>
      markRefundOutcome(tx, transaction.id, refundableAmount, result.status)
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Paystack refund call failed";
    console.error("[performResolveDisputeForSeller] Paystack refund failed", message);
    if (isDuplicateRefundReference(message)) {
      await resolveUnclearRefund(transaction.id, refundRef, refundableAmount, message);
    } else {
      await prisma.$transaction((tx) =>
        queueManualRefund(tx, transaction.id, refundableAmount, message)
      );
    }
  }
}

export async function resolveDisputeForSellerAction(
  _prevState: ResolveDisputeState,
  formData: FormData
): Promise<ResolveDisputeState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "RESOLVE_DISPUTE");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const parsed = notesSchema.safeParse({
    reference: formData.get("reference"),
    adminNotes: formData.get("adminNotes"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { reference, adminNotes } = parsed.data;

  const transaction = await prisma.escrowTransaction.findUnique({
    where: { reference },
  });
  if (!transaction) return { error: "Order not found" };

  // Gated on the order's full value, same convention as forceReleaseAction/
  // forceRefundAction — not just the refundable slice — since that's the
  // amount actually at stake in this decision.
  const amount = Number(transaction.totalPaid);
  if (await amountRequiresDualApproval(amount)) {
    await initiateFinancialApproval(prisma, {
      actionType: "RESOLVE_DISPUTE_POD_PROTECTION",
      targetType: "EscrowTransaction",
      targetId: transaction.id,
      payload: { reference, adminNotes },
      amount,
      reason: adminNotes,
      initiatorId: admin.id,
    });
    revalidatePath("/dashboard/admin", "layout");
    return { pendingApproval: true };
  }

  try {
    await performResolveDisputeForSeller(admin.id, transaction, adminNotes);
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "Could not resolve dispute",
    };
  }

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

/**
 * The evidence shows the item was correct and the dispute was unfounded —
 * seller gets the same full payout a normal buyer confirmation would have
 * given. No Paystack refund: the buyer isn't owed anything back.
 */
/** The actual effect of release-to-seller dispute resolution — see
 *  performForceRelease's doc comment for the actingAdminId split. */
async function performResolveDisputeReleaseToSeller(
  actingAdminId: string,
  transaction: EscrowTransaction,
  adminNotes: string
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await resolveDisputeReleaseToSeller(tx, transaction, adminNotes);
    await logAdminAction(tx, {
      adminId: actingAdminId,
      action: "RESOLVE_DISPUTE_RELEASE_TO_SELLER",
      targetType: "EscrowTransaction",
      targetId: transaction.id,
      previousValue: { status: transaction.status },
      newValue: { status: "COMPLETED" },
      notes: adminNotes,
    });
  });
}

export async function resolveDisputeReleaseToSellerAction(
  _prevState: ResolveDisputeState,
  formData: FormData
): Promise<ResolveDisputeState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "RESOLVE_DISPUTE");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const parsed = notesSchema.safeParse({
    reference: formData.get("reference"),
    adminNotes: formData.get("adminNotes"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { reference, adminNotes } = parsed.data;

  const transaction = await prisma.escrowTransaction.findUnique({
    where: { reference },
  });
  if (!transaction) return { error: "Order not found" };

  const amount = Number(transaction.totalPaid);
  if (await amountRequiresDualApproval(amount)) {
    await initiateFinancialApproval(prisma, {
      actionType: "RESOLVE_DISPUTE_RELEASE_TO_SELLER",
      targetType: "EscrowTransaction",
      targetId: transaction.id,
      payload: { reference, adminNotes },
      amount,
      reason: adminNotes,
      initiatorId: admin.id,
    });
    revalidatePath("/dashboard/admin", "layout");
    return { pendingApproval: true };
  }

  try {
    await performResolveDisputeReleaseToSeller(admin.id, transaction, adminNotes);
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "Could not resolve dispute",
    };
  }

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

export interface MarkPayoutPaidState {
  error?: string;
  success?: boolean;
  pendingApproval?: boolean;
}

/** The actual effect of confirming a payout paid — see performForceRelease's
 *  doc comment for why actingAdminId can differ from the original initiator. */
async function performMarkPayoutPaid(actingAdminId: string, id: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.payoutRequest.update({
      where: { id },
      data: { status: "PAID", paidAt: new Date() },
    });
    await logAdminAction(tx, {
      adminId: actingAdminId,
      action: "MARK_PAYOUT_PAID",
      targetType: "PayoutRequest",
      targetId: id,
      previousValue: { status: "PENDING_MANUAL" },
      newValue: { status: "PAID" },
    });
  });
}

/** Admin confirms a queued PENDING_MANUAL payout was paid out-of-band. */
export async function markPayoutPaidAction(
  _prevState: MarkPayoutPaidState,
  formData: FormData
): Promise<MarkPayoutPaidState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "MANUAL_PAYOUT_APPROVAL");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const id = formData.get("id");
  if (typeof id !== "string" || !id) return { error: "Invalid payout request" };

  const payout = await prisma.payoutRequest.findUnique({ where: { id } });
  if (!payout) return { error: "Payout request not found" };
  if (payout.status === "PAID") return { success: true };

  const amount = Number(payout.amount);
  if (await amountRequiresDualApproval(amount)) {
    await initiateFinancialApproval(prisma, {
      actionType: "MANUAL_PAYOUT_APPROVAL",
      targetType: "PayoutRequest",
      targetId: id,
      payload: { id },
      amount,
      reason: `Confirm manual payout ${payout.reference} paid`,
      initiatorId: admin.id,
    });
    revalidatePath("/dashboard/admin", "layout");
    return { pendingApproval: true };
  }

  await performMarkPayoutPaid(admin.id, id);

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

export interface MarkRefundPaidState {
  error?: string;
  success?: boolean;
  pendingApproval?: boolean;
}

/** The actual effect of confirming a refund paid — see performMarkPayoutPaid,
 *  which this mirrors exactly, just against EscrowTransaction.refundStatus
 *  instead of PayoutRequest.status. actingAdminId can differ from whoever
 *  initiated this (a dual-approval approver), same as every other perform*
 *  helper in this file. */
async function performMarkRefundPaid(actingAdminId: string, reference: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const transaction = await tx.escrowTransaction.findUniqueOrThrow({ where: { reference } });
    await tx.escrowTransaction.update({
      where: { reference },
      data: { refundStatus: "PAID", refundPaidAt: new Date() },
    });
    await logAdminAction(tx, {
      adminId: actingAdminId,
      action: "MARK_REFUND_PAID",
      targetType: "EscrowTransaction",
      targetId: transaction.id,
      previousValue: { refundStatus: transaction.refundStatus },
      newValue: { refundStatus: "PAID" },
    });
  });
}

/** Admin confirms a queued PENDING_MANUAL buyer refund was paid out-of-band
 *  to the buyer's verified checkout bank details.
 *
 *  Audit-found gap (this review): this action previously had no
 *  assertAdminCan check and no dual-approval gate at all — any signed-in
 *  admin, including SUPPORT_ADMIN/COMPLIANCE_ADMIN, could mark an arbitrary-
 *  amount refund as PAID. It now requires the same MANUAL_PAYOUT_APPROVAL
 *  permission as its payout sibling, and queues large amounts through the
 *  identical dual-approval path — reusing that action type (no schema
 *  change needed) and disambiguating by targetType in executeApprovedAction. */
export async function markRefundPaidAction(
  _prevState: MarkRefundPaidState,
  formData: FormData
): Promise<MarkRefundPaidState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "MANUAL_PAYOUT_APPROVAL");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const reference = formData.get("reference");
  if (typeof reference !== "string" || !reference) {
    return { error: "Invalid order" };
  }

  const transaction = await prisma.escrowTransaction.findUnique({ where: { reference } });
  if (!transaction) return { error: "Order not found" };
  if (transaction.refundStatus === "PAID" || transaction.refundStatus === "REFUND_SUCCESS") {
    return { success: true };
  }
  // PENDING_MANUAL: Paystack rejected the refund call outright.
  // REFUND_PENDING / REFUND_SUBMITTED: the refund was decided but Paystack
  // never gave (or we never recorded) a confirmed outcome — an admin who has
  // verified out-of-band that the buyer was actually paid can still resolve
  // these manually rather than leaving them stuck forever.
  const resolvableStates = ["PENDING_MANUAL", "REFUND_PENDING", "REFUND_SUBMITTED"];
  if (!transaction.refundStatus || !resolvableStates.includes(transaction.refundStatus)) {
    return { error: "This order has no pending manual refund" };
  }

  const amount = Number(transaction.refundAmount ?? transaction.totalPaid);
  if (await amountRequiresDualApproval(amount)) {
    await initiateFinancialApproval(prisma, {
      actionType: "MANUAL_PAYOUT_APPROVAL",
      targetType: "EscrowTransaction",
      targetId: transaction.id,
      payload: { reference },
      amount,
      reason: `Confirm manual refund ${reference} paid`,
      initiatorId: admin.id,
    });
    revalidatePath("/dashboard/admin", "layout");
    return { pendingApproval: true };
  }

  await performMarkRefundPaid(admin.id, reference);

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

/** The actual effect of refund-to-buyer dispute resolution (item was wrong
 *  or damaged -> buyer gets a full refund, seller gets nothing) — see
 *  performForceRelease's doc comment for the actingAdminId split. */
async function performResolveDisputeForBuyer(
  actingAdminId: string,
  transaction: EscrowTransaction,
  adminNotes: string
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await resolveDisputeForBuyer(tx, transaction, adminNotes);
    await markRefundPending(tx, transaction.id, transaction.totalPaid);
    await logAdminAction(tx, {
      adminId: actingAdminId,
      action: "RESOLVE_DISPUTE_REFUND_BUYER",
      targetType: "EscrowTransaction",
      targetId: transaction.id,
      previousValue: { status: transaction.status },
      newValue: { status: "REFUNDED" },
      notes: adminNotes,
    });
  });

  const refundRef = refundReferenceFor(transaction);
  try {
    const result = await refundTransaction(
      transaction.paystackReference ?? transaction.reference,
      refundRef
    );
    await prisma.$transaction((tx) =>
      markRefundOutcome(tx, transaction.id, transaction.totalPaid, result.status)
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Paystack refund call failed";
    console.error("[performResolveDisputeForBuyer] Paystack refund failed", message);
    if (isDuplicateRefundReference(message)) {
      await resolveUnclearRefund(transaction.id, refundRef, transaction.totalPaid, message);
    } else {
      await prisma.$transaction((tx) =>
        queueManualRefund(tx, transaction.id, transaction.totalPaid, message)
      );
    }
  }
}

export async function resolveDisputeForBuyerAction(
  _prevState: ResolveDisputeState,
  formData: FormData
): Promise<ResolveDisputeState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "RESOLVE_DISPUTE");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const parsed = notesSchema.safeParse({
    reference: formData.get("reference"),
    adminNotes: formData.get("adminNotes"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { reference, adminNotes } = parsed.data;

  const transaction = await prisma.escrowTransaction.findUnique({
    where: { reference },
  });
  if (!transaction) return { error: "Order not found" };

  const amount = Number(transaction.totalPaid);
  if (await amountRequiresDualApproval(amount)) {
    await initiateFinancialApproval(prisma, {
      actionType: "RESOLVE_DISPUTE_REFUND_BUYER",
      targetType: "EscrowTransaction",
      targetId: transaction.id,
      payload: { reference, adminNotes },
      amount,
      reason: adminNotes,
      initiatorId: admin.id,
    });
    revalidatePath("/dashboard/admin", "layout");
    return { pendingApproval: true };
  }

  try {
    await performResolveDisputeForBuyer(admin.id, transaction, adminNotes);
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "Could not resolve dispute",
    };
  }

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

// ---------------------------------------------------------------------------
// Tab 3 — All Transactions: manual overrides for stuck orders
// ---------------------------------------------------------------------------

const overrideSchema = z.object({
  reference: z.string(),
  adminNotes: z.string().min(3, "Add a short note explaining the override"),
});

export interface OverrideState {
  error?: string;
  success?: boolean;
  /** Set instead of success/error when the amount crossed the dual-approval
   *  threshold: nothing executed yet, a second admin must approve it from
   *  the Pending Approvals panel. */
  pendingApproval?: boolean;
}

/** The actual effect of a force-release — called either directly (below the
 *  dual-approval threshold) or by approveFinancialApprovalAction once a
 *  second admin has approved. `actingAdminId` is the admin whose action is
 *  being logged: the original initiator for an immediate release, or the
 *  approver for one that went through dual approval. */
async function performForceRelease(
  actingAdminId: string,
  transaction: EscrowTransaction,
  adminNotes: string
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await forceReleaseFunds(tx, transaction, adminNotes);
    await logAdminAction(tx, {
      adminId: actingAdminId,
      action: "FORCE_RELEASE",
      targetType: "EscrowTransaction",
      targetId: transaction.id,
      previousValue: { status: transaction.status },
      newValue: { status: "COMPLETED" },
      notes: adminNotes,
    });
  });
}

export async function forceReleaseAction(
  _prevState: OverrideState,
  formData: FormData
): Promise<OverrideState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "FORCE_RELEASE");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const parsed = overrideSchema.safeParse({
    reference: formData.get("reference"),
    adminNotes: formData.get("adminNotes"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { reference, adminNotes } = parsed.data;

  const transaction = await prisma.escrowTransaction.findUnique({ where: { reference } });
  if (!transaction) return { error: "Order not found" };

  const amount = Number(transaction.totalPaid);
  if (await amountRequiresDualApproval(amount)) {
    await initiateFinancialApproval(prisma, {
      actionType: "FORCE_RELEASE",
      targetType: "EscrowTransaction",
      targetId: transaction.id,
      payload: { reference, adminNotes },
      amount,
      reason: adminNotes,
      initiatorId: admin.id,
    });
    revalidatePath("/dashboard/admin", "layout");
    return { pendingApproval: true };
  }

  try {
    await performForceRelease(admin.id, transaction, adminNotes);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not force-release" };
  }

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

/** The actual effect of a force-refund (DB transition + best-effort Paystack
 *  call) — see performForceRelease's doc comment for the actingAdminId split. */
async function performForceRefund(
  actingAdminId: string,
  transaction: EscrowTransaction,
  adminNotes: string
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await forceRefundFunds(tx, transaction, adminNotes);
    await markRefundPending(tx, transaction.id, transaction.totalPaid);
    await logAdminAction(tx, {
      adminId: actingAdminId,
      action: "FORCE_REFUND",
      targetType: "EscrowTransaction",
      targetId: transaction.id,
      previousValue: { status: transaction.status },
      newValue: { status: "REFUNDED" },
      notes: adminNotes,
    });
  });

  const refundRef = refundReferenceFor(transaction);
  try {
    const result = await refundTransaction(
      transaction.paystackReference ?? transaction.reference,
      refundRef
    );
    await prisma.$transaction((tx) =>
      markRefundOutcome(tx, transaction.id, transaction.totalPaid, result.status)
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Paystack refund call failed";
    console.error("[performForceRefund] Paystack refund failed", message);
    if (isDuplicateRefundReference(message)) {
      await resolveUnclearRefund(transaction.id, refundRef, transaction.totalPaid, message);
    } else {
      await prisma.$transaction((tx) =>
        queueManualRefund(tx, transaction.id, transaction.totalPaid, message)
      );
    }
  }
}

export async function forceRefundAction(
  _prevState: OverrideState,
  formData: FormData
): Promise<OverrideState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "FORCE_REFUND");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const parsed = overrideSchema.safeParse({
    reference: formData.get("reference"),
    adminNotes: formData.get("adminNotes"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { reference, adminNotes } = parsed.data;

  const transaction = await prisma.escrowTransaction.findUnique({ where: { reference } });
  if (!transaction) return { error: "Order not found" };

  const amount = Number(transaction.totalPaid);
  if (await amountRequiresDualApproval(amount)) {
    await initiateFinancialApproval(prisma, {
      actionType: "FORCE_REFUND",
      targetType: "EscrowTransaction",
      targetId: transaction.id,
      payload: { reference, adminNotes },
      amount,
      reason: adminNotes,
      initiatorId: admin.id,
    });
    revalidatePath("/dashboard/admin", "layout");
    return { pendingApproval: true };
  }

  try {
    await performForceRefund(admin.id, transaction, adminNotes);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not force-refund" };
  }

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

// ---------------------------------------------------------------------------
// Tab 2 — Users & Controls
// ---------------------------------------------------------------------------

export interface UserActionState {
  error?: string;
  success?: boolean;
  /** Set instead of success/error when a wallet adjustment crossed the
   *  dual-approval threshold: nothing executed yet. */
  pendingApproval?: boolean;
}

const userIdSchema = z.object({ userId: z.string().min(1) });

export async function verifyVendorAction(
  _prevState: UserActionState,
  formData: FormData
): Promise<UserActionState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "VERIFY_VENDOR");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const parsed = userIdSchema.safeParse({ userId: formData.get("userId") });
  if (!parsed.success) return { error: "Invalid user" };

  const target = await prisma.user.findUnique({ where: { id: parsed.data.userId } });
  if (!target) return { error: "User not found" };

  const nextVerified = !target.isVerifiedVendor;

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: target.id },
      data: { isVerifiedVendor: nextVerified },
    });
    await logAdminAction(tx, {
      adminId: admin.id,
      action: nextVerified ? "VERIFY_VENDOR" : "UNVERIFY_VENDOR",
      targetType: "User",
      targetId: target.id,
      previousValue: { isVerifiedVendor: target.isVerifiedVendor },
      newValue: { isVerifiedVendor: nextVerified },
    });
  });

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

const setAdminRoleSchema = z.object({
  userId: z.string().min(1),
  adminRole: z.enum(["SUPER_ADMIN", "FINANCE_ADMIN", "SUPPORT_ADMIN", "COMPLIANCE_ADMIN"]),
});

/** Explicitly assigns a least-privilege sub-role to another admin account.
 *  SUPER_ADMIN-only. Self-targeting is blocked (use a different super admin
 *  to change your own role, so one admin can never lock themselves out by
 *  accident), and demoting the last effective SUPER_ADMIN is blocked so the
 *  platform can never end up with zero super admins. */
export async function setAdminRoleAction(
  _prevState: UserActionState,
  formData: FormData
): Promise<UserActionState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "SET_ADMIN_ROLE");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const parsed = setAdminRoleSchema.safeParse({
    userId: formData.get("userId"),
    adminRole: formData.get("adminRole"),
  });
  if (!parsed.success) return { error: "Invalid role selection" };

  if (parsed.data.userId === admin.id) {
    return { error: "Ask another super admin to change your own role" };
  }

  const target = await prisma.user.findUnique({ where: { id: parsed.data.userId } });
  if (!target || target.role !== "ADMIN") return { error: "Admin not found" };

  const previousRole = effectiveAdminRole(target);
  const nextRole = parsed.data.adminRole;

  if (previousRole === "SUPER_ADMIN" && nextRole !== "SUPER_ADMIN") {
    const otherSuperAdmins = await prisma.user.count({
      where: {
        role: "ADMIN",
        id: { not: target.id },
        OR: [{ adminRole: "SUPER_ADMIN" }, { adminRole: null }],
      },
    });
    if (otherSuperAdmins === 0) {
      return { error: "Cannot remove the last super admin — assign another super admin first" };
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: target.id },
      data: { adminRole: nextRole },
    });
    await logAdminAction(tx, {
      adminId: admin.id,
      action: "ADMIN_ROLE_SET",
      targetType: "User",
      targetId: target.id,
      previousValue: { adminRole: target.adminRole },
      newValue: { adminRole: nextRole },
      notes: `${target.email} role changed from ${previousRole} to ${nextRole}`,
    });
  });

  revalidatePath("/dashboard/admin/security");
  return { success: true };
}

const customFeeSchema = z.object({
  userId: z.string().min(1),
  customFeePercent: z.string(),
});

/** Sets (or, with an empty value, clears) a seller's VIP/partner fee override. */
export async function setCustomFeeAction(
  _prevState: UserActionState,
  formData: FormData
): Promise<UserActionState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "SET_CUSTOM_FEE");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const parsed = customFeeSchema.safeParse({
    userId: formData.get("userId"),
    customFeePercent: formData.get("customFeePercent"),
  });
  if (!parsed.success) return { error: "Invalid input" };

  const target = await prisma.user.findUnique({ where: { id: parsed.data.userId } });
  if (!target) return { error: "User not found" };

  const raw = parsed.data.customFeePercent.trim();
  let nextValue: number | null = null;
  if (raw !== "") {
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0 || num > 100) {
      return { error: "Enter a fee percent between 0 and 100, or leave blank to clear" };
    }
    nextValue = num;
  }

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: target.id },
      data: { customFeePercent: nextValue },
    });
    await logAdminAction(tx, {
      adminId: admin.id,
      action: "SET_CUSTOM_FEE",
      targetType: "User",
      targetId: target.id,
      previousValue: { customFeePercent: target.customFeePercent },
      newValue: { customFeePercent: nextValue },
    });
  });

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

const adjustWalletSchema = z.object({
  userId: z.string().min(1),
  direction: z.enum(["CREDIT", "DEBIT"]),
  amount: z.coerce.number().positive("Enter a positive Naira amount"),
  reason: z.string().min(3, "Add a short reason for this adjustment"),
});

/** The actual effect of a wallet adjustment — see performForceRelease's doc
 *  comment for why actingAdminId can differ from the original initiator. */
async function performWalletAdjustment(
  actingAdminId: string,
  userId: string,
  direction: "CREDIT" | "DEBIT",
  amount: number,
  reason: string
): Promise<void> {
  const target = await prisma.user.findUniqueOrThrow({ where: { id: userId } });

  await prisma.$transaction(async (tx) => {
    let updated;
    if (direction === "DEBIT") {
      // The balance can move between the read above and this write (a
      // concurrent withdrawal, another admin adjustment) — guard the
      // decrement with the same atomic gte check processWithdrawal uses,
      // instead of trusting the stale `target.walletBalance` read.
      const guard = await tx.user.updateMany({
        where: { id: userId, walletBalance: { gte: amount } },
        data: { walletBalance: { decrement: amount } },
      });
      if (guard.count !== 1) {
        throw new Error("INSUFFICIENT_BALANCE");
      }
      updated = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    } else {
      updated = await tx.user.update({
        where: { id: userId },
        data: { walletBalance: { increment: amount } },
      });
    }
    await tx.ledgerEntry.create({
      data: {
        userId,
        type: direction,
        amount,
        balanceAfter: updated.walletBalance,
        description: `Admin ${direction === "CREDIT" ? "credit" : "debit"}: ${reason}`,
      },
    });
    await logAdminAction(tx, {
      adminId: actingAdminId,
      action: direction === "CREDIT" ? "CREDIT_WALLET" : "DEBIT_WALLET",
      targetType: "User",
      targetId: userId,
      previousValue: { walletBalance: target.walletBalance.toString() },
      newValue: { walletBalance: updated.walletBalance.toString() },
      notes: reason,
    });
  });
}

/** Manual Naira credit/debit to a user's wallet — distinct from setCustomFeeAction's
 *  percentage-based fee override, so the two are never confused in the UI. */
export async function adjustWalletAction(
  _prevState: UserActionState,
  formData: FormData
): Promise<UserActionState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "WALLET_ADJUSTMENT");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const parsed = adjustWalletSchema.safeParse({
    userId: formData.get("userId"),
    direction: formData.get("direction"),
    amount: formData.get("amount"),
    reason: formData.get("reason"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { userId, direction, amount, reason } = parsed.data;

  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) return { error: "User not found" };

  if (await amountRequiresDualApproval(amount)) {
    await initiateFinancialApproval(prisma, {
      actionType: "WALLET_ADJUSTMENT",
      targetType: "User",
      targetId: userId,
      payload: { userId, direction, amount, reason },
      amount,
      reason,
      initiatorId: admin.id,
    });
    revalidatePath("/dashboard/admin", "layout");
    return { pendingApproval: true };
  }

  try {
    await performWalletAdjustment(admin.id, userId, direction, amount, reason);
  } catch (err) {
    if (err instanceof Error && err.message === "INSUFFICIENT_BALANCE") {
      return { error: "Debit amount exceeds the user's wallet balance" };
    }
    console.error("[adjustWalletAction] Failed", err);
    return { error: "Could not adjust wallet balance, please try again" };
  }

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

const suspendSchema = z.object({
  userId: z.string().min(1),
  reason: z.string().optional(),
});

export async function suspendUserAction(
  _prevState: UserActionState,
  formData: FormData
): Promise<UserActionState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "SUSPEND_USER");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const parsed = suspendSchema.safeParse({
    userId: formData.get("userId"),
    reason: formData.get("reason") || undefined,
  });
  if (!parsed.success) return { error: "Invalid input" };

  const target = await prisma.user.findUnique({ where: { id: parsed.data.userId } });
  if (!target) return { error: "User not found" };

  const reason = parsed.data.reason || "Suspended by admin";

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: target.id },
      // Bumping sessionVersion here invalidates any session cookie the
      // suspended account already has — suspension takes effect immediately,
      // not just on this user's next sign-in.
      data: { isSuspended: true, suspendedReason: reason, sessionVersion: { increment: 1 } },
    });
    await logAdminAction(tx, {
      adminId: admin.id,
      action: "SUSPEND_USER",
      targetType: "User",
      targetId: target.id,
      previousValue: { isSuspended: target.isSuspended },
      newValue: { isSuspended: true, suspendedReason: reason },
      notes: reason,
    });
  });

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

export async function unsuspendUserAction(
  _prevState: UserActionState,
  formData: FormData
): Promise<UserActionState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "SUSPEND_USER");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const parsed = userIdSchema.safeParse({ userId: formData.get("userId") });
  if (!parsed.success) return { error: "Invalid user" };

  const target = await prisma.user.findUnique({ where: { id: parsed.data.userId } });
  if (!target) return { error: "User not found" };

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: target.id },
      data: { isSuspended: false, suspendedReason: null },
    });
    await logAdminAction(tx, {
      adminId: admin.id,
      action: "UNSUSPEND_USER",
      targetType: "User",
      targetId: target.id,
      previousValue: { isSuspended: true },
      newValue: { isSuspended: false },
    });
  });

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

// ---------------------------------------------------------------------------
// Tab 4 — Platform & Fee Config
// ---------------------------------------------------------------------------

export interface ConfigState {
  error?: string;
  success?: boolean;
}

const configSchema = z.object({
  platformName: z.string().min(1, "Platform name is required"),
  supportEmail: z.string().email("Enter a valid support email"),
  supportWhatsApp: z.string().optional().default(""),
  escrowFeePercent: z.coerce.number().min(0).max(100),
  minEscrowFeeKobo: z.coerce.number().int().min(0),
  maxEscrowFeeKobo: z.coerce.number().int().min(0),
  minOrderAmountKobo: z.coerce.number().int().min(0),
  tier1MaxOrderNaira: z.coerce.number().int().min(0),
  tier2MaxOrderNaira: z.coerce.number().int().min(0),
  maxOrderAmountNaira: z.coerce.number().int().min(0),
  minWithdrawalKobo: z.coerce.number().int().min(0),
  autoReleaseHours: z.coerce.number().int().min(1),
  payoutSlaHours: z.coerce.number().int().min(1),
  allowNewSignups: z.coerce.boolean(),
  requireSignupOtp: z.coerce.boolean(),
  signupOtpExpiryMinutes: z.coerce.number().int().min(1),
  signupOtpResendCooldownSeconds: z.coerce.number().int().min(10),
  payoutsEnabled: z.coerce.boolean(),
  requireBankVerification: z.coerce.boolean(),
  allowDepositMode: z.coerce.boolean(),
  defaultDepositPercent: z.coerce.number().int().min(1).max(99),
  announcementBanner: z.string().optional().default(""),
  evidenceMinWidthPx: z.coerce.number().int().min(1),
  evidenceMinHeightPx: z.coerce.number().int().min(1),
  evidenceMaxDarknessMean: z.coerce.number().int().min(0).max(255),
  evidenceMinContrastStdDev: z.coerce.number().int().min(0).max(255),
  evidenceMinBlurVariance: z.coerce.number().int().min(0),
  evidenceDuplicateHammingMax: z.coerce.number().int().min(0).max(64),
  evidenceStaleCaptureHours: z.coerce.number().int().min(1),
});

export async function updatePlatformConfigAction(
  _prevState: ConfigState,
  formData: FormData
): Promise<ConfigState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "EDIT_PLATFORM_CONFIG");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const parsed = configSchema.safeParse({
    platformName: formData.get("platformName"),
    supportEmail: formData.get("supportEmail"),
    supportWhatsApp: formData.get("supportWhatsApp") ?? "",
    escrowFeePercent: formData.get("escrowFeePercent"),
    minEscrowFeeKobo: formData.get("minEscrowFeeKobo"),
    maxEscrowFeeKobo: formData.get("maxEscrowFeeKobo"),
    minOrderAmountKobo: formData.get("minOrderAmountKobo"),
    tier1MaxOrderNaira: formData.get("tier1MaxOrderNaira"),
    tier2MaxOrderNaira: formData.get("tier2MaxOrderNaira"),
    maxOrderAmountNaira: formData.get("maxOrderAmountNaira"),
    minWithdrawalKobo: formData.get("minWithdrawalKobo"),
    autoReleaseHours: formData.get("autoReleaseHours"),
    payoutSlaHours: formData.get("payoutSlaHours"),
    allowNewSignups: formData.get("allowNewSignups") === "on",
    requireSignupOtp: formData.get("requireSignupOtp") === "on",
    signupOtpExpiryMinutes: formData.get("signupOtpExpiryMinutes"),
    signupOtpResendCooldownSeconds: formData.get("signupOtpResendCooldownSeconds"),
    payoutsEnabled: formData.get("payoutsEnabled") === "on",
    requireBankVerification: formData.get("requireBankVerification") === "on",
    allowDepositMode: formData.get("allowDepositMode") === "on",
    defaultDepositPercent: formData.get("defaultDepositPercent"),
    announcementBanner: formData.get("announcementBanner") ?? "",
    evidenceMinWidthPx: formData.get("evidenceMinWidthPx"),
    evidenceMinHeightPx: formData.get("evidenceMinHeightPx"),
    evidenceMaxDarknessMean: formData.get("evidenceMaxDarknessMean"),
    evidenceMinContrastStdDev: formData.get("evidenceMinContrastStdDev"),
    evidenceMinBlurVariance: formData.get("evidenceMinBlurVariance"),
    evidenceDuplicateHammingMax: formData.get("evidenceDuplicateHammingMax"),
    evidenceStaleCaptureHours: formData.get("evidenceStaleCaptureHours"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  if (parsed.data.minEscrowFeeKobo > parsed.data.maxEscrowFeeKobo) {
    return { error: "Min fee cap cannot exceed the max fee cap" };
  }
  if (koboToNaira(parsed.data.minOrderAmountKobo) > parsed.data.tier1MaxOrderNaira) {
    return { error: "Min order amount cannot exceed the Tier 1 cap" };
  }
  if (parsed.data.tier1MaxOrderNaira > parsed.data.tier2MaxOrderNaira) {
    return { error: "Tier 1 cap cannot exceed the Tier 2 cap" };
  }
  if (parsed.data.tier2MaxOrderNaira > parsed.data.maxOrderAmountNaira) {
    return { error: "Tier 2 cap cannot exceed the Tier 3 (max) cap" };
  }

  const before = await getPlatformConfig();

  const { announcementBanner, ...rest } = parsed.data;

  await prisma.$transaction(async (tx) => {
    await tx.platformConfig.upsert({
      where: { id: "default" },
      create: { id: "default", ...rest, announcementBanner: announcementBanner || null },
      update: { ...rest, announcementBanner: announcementBanner || null },
    });
    await logAdminAction(tx, {
      adminId: admin.id,
      action: "UPDATE_PLATFORM_CONFIG",
      targetType: "PlatformConfig",
      targetId: "default",
      previousValue: {
        platformName: before.platformName,
        supportEmail: before.supportEmail,
        supportWhatsApp: before.supportWhatsApp,
        escrowFeePercent: before.escrowFeePercent,
        minEscrowFeeKobo: before.minEscrowFeeKobo,
        maxEscrowFeeKobo: before.maxEscrowFeeKobo,
        minOrderAmountKobo: before.minOrderAmountKobo,
        tier1MaxOrderNaira: before.tier1MaxOrderNaira,
        tier2MaxOrderNaira: before.tier2MaxOrderNaira,
        maxOrderAmountNaira: before.maxOrderAmountNaira,
        minWithdrawalKobo: before.minWithdrawalKobo,
        autoReleaseHours: before.autoReleaseHours,
        payoutSlaHours: before.payoutSlaHours,
        allowNewSignups: before.allowNewSignups,
        requireSignupOtp: before.requireSignupOtp,
        signupOtpExpiryMinutes: before.signupOtpExpiryMinutes,
        signupOtpResendCooldownSeconds: before.signupOtpResendCooldownSeconds,
        payoutsEnabled: before.payoutsEnabled,
        requireBankVerification: before.requireBankVerification,
        allowDepositMode: before.allowDepositMode,
        defaultDepositPercent: before.defaultDepositPercent,
        announcementBanner: before.announcementBanner,
        evidenceMinWidthPx: before.evidenceMinWidthPx,
        evidenceMinHeightPx: before.evidenceMinHeightPx,
        evidenceMaxDarknessMean: before.evidenceMaxDarknessMean,
        evidenceMinContrastStdDev: before.evidenceMinContrastStdDev,
        evidenceMinBlurVariance: before.evidenceMinBlurVariance,
        evidenceDuplicateHammingMax: before.evidenceDuplicateHammingMax,
        evidenceStaleCaptureHours: before.evidenceStaleCaptureHours,
      },
      newValue: { ...rest, announcementBanner: announcementBanner || null },
    });
  });

  revalidatePlatformConfig();
  revalidatePath("/dashboard/admin", "layout");
  revalidatePath("/");
  return { success: true };
}

// ---------------------------------------------------------------------------
// Tab 6 — Affiliate & Referral Settings
// ---------------------------------------------------------------------------

export interface AffiliateConfigState {
  error?: string;
  success?: boolean;
}

const affiliateConfigSchema = z.object({
  referralsEnabled: z.coerce.boolean(),
  referralBonusKobo: z.coerce.number().int().min(0),
  referralCommissionPercent: z.coerce.number().min(0).max(100),
});

export async function updateAffiliateConfigAction(
  _prevState: AffiliateConfigState,
  formData: FormData
): Promise<AffiliateConfigState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "EDIT_PLATFORM_CONFIG");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const parsed = affiliateConfigSchema.safeParse({
    referralsEnabled: formData.get("referralsEnabled") === "on",
    referralBonusKobo: formData.get("referralBonusKobo"),
    referralCommissionPercent: formData.get("referralCommissionPercent"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const before = await getPlatformConfig();

  await prisma.$transaction(async (tx) => {
    await tx.platformConfig.upsert({
      where: { id: "default" },
      create: { id: "default", ...parsed.data },
      update: parsed.data,
    });
    await logAdminAction(tx, {
      adminId: admin.id,
      action: "UPDATE_AFFILIATE_CONFIG",
      targetType: "PlatformConfig",
      targetId: "default",
      previousValue: {
        referralsEnabled: before.referralsEnabled,
        referralBonusKobo: before.referralBonusKobo,
        referralCommissionPercent: before.referralCommissionPercent,
      },
      newValue: parsed.data,
    });
  });

  revalidatePlatformConfig();
  revalidatePath("/dashboard/admin", "layout");
  revalidatePath("/dashboard/seller/referrals");
  return { success: true };
}

// ---------------------------------------------------------------------------
// User detail: Reset Password
// ---------------------------------------------------------------------------

export interface ResetPasswordState {
  error?: string;
  newPassword?: string;
}

function generateTempPassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  let out = "";
  for (let i = 0; i < 12; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

/** Generates a fresh temporary password for a seller/admin account and shows it once to the admin. */
export async function resetUserPasswordAction(
  _prevState: ResetPasswordState,
  formData: FormData
): Promise<ResetPasswordState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "RESET_USER_PASSWORD");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const parsed = userIdSchema.safeParse({ userId: formData.get("userId") });
  if (!parsed.success) return { error: "Invalid user" };

  if (parsed.data.userId === admin.id) {
    return { error: "Use \"Change my password\" in Security Settings for your own account" };
  }

  const target = await prisma.user.findUnique({ where: { id: parsed.data.userId } });
  if (!target) return { error: "User not found" };

  const newPassword = generateTempPassword();
  const passwordHash = await hashPassword(newPassword);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: target.id }, data: { passwordHash } });
    await bumpSessionVersion(tx, target.id);
    await logAdminAction(tx, {
      adminId: admin.id,
      action: "RESET_PASSWORD",
      targetType: "User",
      targetId: target.id,
      notes: "Admin generated a new temporary password",
    });
  });

  revalidatePath(`/dashboard/admin/users/${target.id}`);
  revalidatePath("/dashboard/admin/security");
  return { newPassword };
}

export interface ChangeOwnPasswordState {
  error?: string;
  success?: boolean;
}

const changeOwnPasswordSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password"),
  newPassword: z.string().min(8, "New password must be at least 8 characters"),
});

/** Self-service password change for the signed-in admin. Requires the
 *  current password as proof of possession (unlike resetUserPasswordAction,
 *  which an admin uses on *other* accounts and which has no such proof).
 *  Bumps sessionVersion to sign out every other active session for this
 *  account, then re-issues a fresh one so the admin doing the change stays
 *  signed in. */
export async function changeOwnPasswordAction(
  _prevState: ChangeOwnPasswordState,
  formData: FormData
): Promise<ChangeOwnPasswordState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };

  const parsed = changeOwnPasswordSchema.safeParse({
    currentPassword: formData.get("currentPassword"),
    newPassword: formData.get("newPassword"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const valid = await verifyPassword(parsed.data.currentPassword, admin.passwordHash);
  if (!valid) return { error: "Current password is incorrect" };

  const passwordHash = await hashPassword(parsed.data.newPassword);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: admin.id }, data: { passwordHash } });
    await bumpSessionVersion(tx, admin.id);
    await logAdminAction(tx, {
      adminId: admin.id,
      action: "PASSWORD_CHANGED_SELF",
      targetType: "User",
      targetId: admin.id,
    });
  });

  await createSession(admin.id);
  revalidatePath("/dashboard/admin/security");
  return { success: true };
}

// ---------------------------------------------------------------------------
// KYC Tier Review
// ---------------------------------------------------------------------------

export interface KycReviewState {
  error?: string;
  success?: boolean;
}

/** Approves a seller's pending Tier 2 (NIN/BVN) or Tier 3 (CAC) submission — the tier is inferred from which doc type they submitted. */
export async function approveKycAction(
  _prevState: KycReviewState,
  formData: FormData
): Promise<KycReviewState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "APPROVE_KYC");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const parsed = userIdSchema.safeParse({ userId: formData.get("userId") });
  if (!parsed.success) return { error: "Invalid user" };

  const target = await prisma.user.findUnique({ where: { id: parsed.data.userId } });
  if (!target) return { error: "User not found" };
  if (target.kycStatus !== "PENDING") {
    return { error: "No pending KYC submission for this user" };
  }

  const newTier = target.kycIdType === "CAC" ? 3 : 2;

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: target.id },
      data: { kycStatus: "APPROVED", kycTier: newTier, kycRejectionReason: null },
    });
    await logAdminAction(tx, {
      adminId: admin.id,
      action: "APPROVE_KYC",
      targetType: "User",
      targetId: target.id,
      previousValue: { kycStatus: target.kycStatus, kycTier: target.kycTier },
      newValue: { kycStatus: "APPROVED", kycTier: newTier },
    });
  });

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

const kycRejectSchema = z.object({
  userId: z.string().min(1),
  reason: z.string().min(3, "Add a short reason for the rejection"),
});

export async function rejectKycAction(
  _prevState: KycReviewState,
  formData: FormData
): Promise<KycReviewState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "APPROVE_KYC");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const parsed = kycRejectSchema.safeParse({
    userId: formData.get("userId"),
    reason: formData.get("reason"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const target = await prisma.user.findUnique({ where: { id: parsed.data.userId } });
  if (!target) return { error: "User not found" };

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: target.id },
      data: { kycStatus: "REJECTED", kycRejectionReason: parsed.data.reason },
    });
    await logAdminAction(tx, {
      adminId: admin.id,
      action: "REJECT_KYC",
      targetType: "User",
      targetId: target.id,
      previousValue: { kycStatus: target.kycStatus },
      newValue: { kycStatus: "REJECTED" },
      notes: parsed.data.reason,
    });
  });

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

const setKycTierSchema = z.object({
  userId: z.string().min(1),
  kycTier: z.coerce.number().int().min(1).max(3),
});

/** Direct admin override of a seller's tier, independent of the submit/approve flow above. */
export async function setSellerKycTierAction(
  _prevState: UserActionState,
  formData: FormData
): Promise<UserActionState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "APPROVE_KYC");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const parsed = setKycTierSchema.safeParse({
    userId: formData.get("userId"),
    kycTier: formData.get("kycTier"),
  });
  if (!parsed.success) return { error: "Invalid input" };

  const target = await prisma.user.findUnique({ where: { id: parsed.data.userId } });
  if (!target) return { error: "User not found" };

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: target.id },
      data: { kycTier: parsed.data.kycTier },
    });
    await logAdminAction(tx, {
      adminId: admin.id,
      action: "SET_KYC_TIER",
      targetType: "User",
      targetId: target.id,
      previousValue: { kycTier: target.kycTier },
      newValue: { kycTier: parsed.data.kycTier },
    });
  });

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

// ---------------------------------------------------------------------------
// Dual approval — Pending Approvals panel
// ---------------------------------------------------------------------------

/** Runs the real effect for an approved request, dispatched by actionType.
 *  Each branch reuses the exact same perform* helper the direct (below-
 *  threshold) code path calls, so approved and immediate execution can
 *  never diverge in behavior. */
async function executeApprovedAction(
  approval: { actionType: string; targetType: string; targetId: string; payload: unknown; reason: string },
  actingAdminId: string
): Promise<void> {
  const payload = approval.payload as Record<string, unknown>;

  switch (approval.actionType) {
    case "FORCE_RELEASE": {
      const transaction = await prisma.escrowTransaction.findUnique({
        where: { id: approval.targetId },
      });
      if (!transaction) throw new Error("Order no longer exists");
      await performForceRelease(actingAdminId, transaction, String(payload.adminNotes ?? approval.reason));
      return;
    }
    case "FORCE_REFUND": {
      const transaction = await prisma.escrowTransaction.findUnique({
        where: { id: approval.targetId },
      });
      if (!transaction) throw new Error("Order no longer exists");
      await performForceRefund(actingAdminId, transaction, String(payload.adminNotes ?? approval.reason));
      return;
    }
    case "WALLET_ADJUSTMENT": {
      const direction = payload.direction === "DEBIT" ? "DEBIT" : "CREDIT";
      await performWalletAdjustment(
        actingAdminId,
        String(payload.userId),
        direction,
        Number(payload.amount),
        String(payload.reason ?? approval.reason)
      );
      return;
    }
    case "MANUAL_PAYOUT_APPROVAL": {
      // Reused for two distinct effects, disambiguated by targetType, so
      // confirming a manual refund paid doesn't need its own schema-level
      // ApprovalActionType enum value (see markRefundPaidAction).
      if (approval.targetType === "EscrowTransaction") {
        await performMarkRefundPaid(actingAdminId, String(payload.reference));
      } else {
        await performMarkPayoutPaid(actingAdminId, String(payload.id ?? approval.targetId));
      }
      return;
    }
    case "RESOLVE_DISPUTE_POD_PROTECTION": {
      const transaction = await prisma.escrowTransaction.findUnique({
        where: { id: approval.targetId },
      });
      if (!transaction) throw new Error("Order no longer exists");
      await performResolveDisputeForSeller(actingAdminId, transaction, String(payload.adminNotes ?? approval.reason));
      return;
    }
    case "RESOLVE_DISPUTE_RELEASE_TO_SELLER": {
      const transaction = await prisma.escrowTransaction.findUnique({
        where: { id: approval.targetId },
      });
      if (!transaction) throw new Error("Order no longer exists");
      await performResolveDisputeReleaseToSeller(actingAdminId, transaction, String(payload.adminNotes ?? approval.reason));
      return;
    }
    case "RESOLVE_DISPUTE_REFUND_BUYER": {
      const transaction = await prisma.escrowTransaction.findUnique({
        where: { id: approval.targetId },
      });
      if (!transaction) throw new Error("Order no longer exists");
      await performResolveDisputeForBuyer(actingAdminId, transaction, String(payload.adminNotes ?? approval.reason));
      return;
    }
    default:
      throw new Error(`Unknown approval action type: ${approval.actionType}`);
  }
}

export interface ApprovalActionState {
  error?: string;
  success?: boolean;
}

const approvalIdSchema = z.object({ approvalId: z.string().min(1) });

const approveSchema = z.object({
  approvalId: z.string().min(1),
  totpCode: z.string().min(6, "Enter your 6-digit authenticator code"),
});

/**
 * Approves and executes a queued financial request. Requires: a different
 * admin than the initiator (enforced by claimApprovalForExecution), the
 * FINANCE/SUPER_ADMIN role, and a FRESH TOTP code checked right here —
 * being logged in is not enough, every approval re-proves possession of
 * the authenticator in the moment, and the exact code used can never be
 * replayed (mfaLastUsedCounter).
 */
export async function approveFinancialApprovalAction(
  _prevState: ApprovalActionState,
  formData: FormData
): Promise<ApprovalActionState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "APPROVE_FINANCIAL_APPROVAL");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const parsed = approveSchema.safeParse({
    approvalId: formData.get("approvalId"),
    totpCode: formData.get("totpCode"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { approvalId, totpCode } = parsed.data;

  if (!admin.mfaEnabled || !admin.mfaSecretEncrypted) {
    return {
      error: "Enable two-factor authentication in Security Settings before approving financial requests.",
    };
  }

  const { allowed } = await checkMfaRateLimit(admin.id);
  if (!allowed) return { error: "Too many attempts. Please wait a few minutes and try again." };

  const secret = decryptMfaSecret(admin.mfaSecretEncrypted);
  if (!secret) return { error: "Could not read your authenticator secret. Contact a super admin." };

  const check = verifyTotpCode(secret, totpCode, admin.email, admin.mfaLastUsedCounter);
  if (!check.valid) return { error: "Incorrect or already-used authenticator code" };

  let approval;
  try {
    approval = await claimApprovalForExecution(prisma, approvalId, admin.id);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not claim this approval" };
  }

  // Record the consumed TOTP counter before running the effect, so this
  // exact code can never be replayed even if execution below fails.
  await prisma.user.update({
    where: { id: admin.id },
    data: { mfaLastUsedCounter: check.usedCounter },
  });

  try {
    await executeApprovedAction(approval, admin.id);
    await markApprovalExecuted(prisma, approval.id);
  } catch (err) {
    console.error("[approveFinancialApprovalAction] Execution failed", err);
    return {
      error:
        "Approved, but execution failed — this is safe to retry from Pending Approvals with a fresh code.",
    };
  }

  await logAdminAction(prisma, {
    adminId: admin.id,
    action: `APPROVE_${approval.actionType}`,
    targetType: approval.targetType,
    targetId: approval.targetId,
    previousValue: { status: "PENDING", initiatorId: approval.initiatorId },
    newValue: { status: "EXECUTED" },
    notes: approval.reason,
  });

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

const rejectApprovalSchema = z.object({
  approvalId: z.string().min(1),
  note: z.string().min(3, "Add a short reason for rejecting this request"),
});

export async function rejectFinancialApprovalAction(
  _prevState: ApprovalActionState,
  formData: FormData
): Promise<ApprovalActionState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  try {
    assertAdminCan(admin, "APPROVE_FINANCIAL_APPROVAL");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Forbidden" };
  }

  const parsed = rejectApprovalSchema.safeParse({
    approvalId: formData.get("approvalId"),
    note: formData.get("note"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  try {
    await rejectFinancialApproval(prisma, parsed.data.approvalId, admin.id, parsed.data.note);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not reject this request" };
  }

  await logAdminAction(prisma, {
    adminId: admin.id,
    action: "REJECT_FINANCIAL_APPROVAL",
    targetType: "FinancialApproval",
    targetId: parsed.data.approvalId,
    notes: parsed.data.note,
  });

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

/** The original initiator can withdraw their own request while it is still
 *  PENDING — distinct from rejectFinancialApprovalAction, which is a
 *  second admin declining it. */
export async function cancelFinancialApprovalAction(
  _prevState: ApprovalActionState,
  formData: FormData
): Promise<ApprovalActionState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };

  const parsed = approvalIdSchema.safeParse({ approvalId: formData.get("approvalId") });
  if (!parsed.success) return { error: "Invalid request" };

  try {
    await cancelFinancialApproval(prisma, parsed.data.approvalId, admin.id);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not cancel this request" };
  }

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}
