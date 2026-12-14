"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin } from "@/lib/session";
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
import { hashPassword } from "@/lib/password";
import {
  queueManualRefund,
  markRefundPending,
  markRefundOutcome,
  refundReferenceFor,
  isDuplicateRefundReference,
  resolveUnclearRefund,
} from "@/lib/refund";

export interface ResolveDisputeState {
  error?: string;
  success?: boolean;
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
export async function resolveDisputeForSellerAction(
  _prevState: ResolveDisputeState,
  formData: FormData
): Promise<ResolveDisputeState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };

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
  try {
    await prisma.$transaction(async (tx) => {
      await resolveDisputeForSeller(tx, transaction, adminNotes);
      await markRefundPending(tx, transaction.id, refundableAmount);
      await logAdminAction(tx, {
        adminId: admin.id,
        action: "RESOLVE_DISPUTE_POD_PROTECTION",
        targetType: "EscrowTransaction",
        targetId: transaction.id,
        previousValue: { status: transaction.status },
        newValue: { status: "COMPLETED" },
        notes: adminNotes,
      });
    });
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "Could not resolve dispute",
    };
  }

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
    console.error("[resolveDisputeForSellerAction] Paystack refund failed", message);
    if (isDuplicateRefundReference(message)) {
      await resolveUnclearRefund(transaction.id, refundRef, refundableAmount, message);
    } else {
      await prisma.$transaction((tx) =>
        queueManualRefund(tx, transaction.id, refundableAmount, message)
      );
    }
  }

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

/**
 * The evidence shows the item was correct and the dispute was unfounded —
 * seller gets the same full payout a normal buyer confirmation would have
 * given. No Paystack refund: the buyer isn't owed anything back.
 */
export async function resolveDisputeReleaseToSellerAction(
  _prevState: ResolveDisputeState,
  formData: FormData
): Promise<ResolveDisputeState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };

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

  try {
    await prisma.$transaction(async (tx) => {
      await resolveDisputeReleaseToSeller(tx, transaction, adminNotes);
      await logAdminAction(tx, {
        adminId: admin.id,
        action: "RESOLVE_DISPUTE_RELEASE_TO_SELLER",
        targetType: "EscrowTransaction",
        targetId: transaction.id,
        previousValue: { status: transaction.status },
        newValue: { status: "COMPLETED" },
        notes: adminNotes,
      });
    });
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
}

/** Admin confirms a queued PENDING_MANUAL payout was paid out-of-band. */
export async function markPayoutPaidAction(
  _prevState: MarkPayoutPaidState,
  formData: FormData
): Promise<MarkPayoutPaidState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };

  const id = formData.get("id");
  if (typeof id !== "string" || !id) return { error: "Invalid payout request" };

  const payout = await prisma.payoutRequest.findUnique({ where: { id } });
  if (!payout) return { error: "Payout request not found" };
  if (payout.status === "PAID") return { success: true };

  await prisma.$transaction(async (tx) => {
    await tx.payoutRequest.update({
      where: { id },
      data: { status: "PAID", paidAt: new Date() },
    });
    await logAdminAction(tx, {
      adminId: admin.id,
      action: "MARK_PAYOUT_PAID",
      targetType: "PayoutRequest",
      targetId: id,
      previousValue: { status: "PENDING_MANUAL" },
      newValue: { status: "PAID" },
    });
  });

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

export interface MarkRefundPaidState {
  error?: string;
  success?: boolean;
}

/** Admin confirms a queued PENDING_MANUAL buyer refund was paid out-of-band
 *  to the buyer's verified checkout bank details. */
export async function markRefundPaidAction(
  _prevState: MarkRefundPaidState,
  formData: FormData
): Promise<MarkRefundPaidState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };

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

  await prisma.$transaction(async (tx) => {
    await tx.escrowTransaction.update({
      where: { reference },
      data: { refundStatus: "PAID", refundPaidAt: new Date() },
    });
    await logAdminAction(tx, {
      adminId: admin.id,
      action: "MARK_REFUND_PAID",
      targetType: "EscrowTransaction",
      targetId: transaction.id,
      previousValue: { refundStatus: transaction.refundStatus },
      newValue: { refundStatus: "PAID" },
    });
  });

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

/** Item was wrong or damaged -> buyer gets a full refund, seller gets nothing. */
export async function resolveDisputeForBuyerAction(
  _prevState: ResolveDisputeState,
  formData: FormData
): Promise<ResolveDisputeState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };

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

  try {
    await prisma.$transaction(async (tx) => {
      await resolveDisputeForBuyer(tx, transaction, adminNotes);
      await markRefundPending(tx, transaction.id, transaction.totalPaid);
      await logAdminAction(tx, {
        adminId: admin.id,
        action: "RESOLVE_DISPUTE_REFUND_BUYER",
        targetType: "EscrowTransaction",
        targetId: transaction.id,
        previousValue: { status: transaction.status },
        newValue: { status: "REFUNDED" },
        notes: adminNotes,
      });
    });
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "Could not resolve dispute",
    };
  }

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
    console.error("[resolveDisputeForBuyerAction] Paystack refund failed", message);
    if (isDuplicateRefundReference(message)) {
      await resolveUnclearRefund(transaction.id, refundRef, transaction.totalPaid, message);
    } else {
      await prisma.$transaction((tx) =>
        queueManualRefund(tx, transaction.id, transaction.totalPaid, message)
      );
    }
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
}

export async function forceReleaseAction(
  _prevState: OverrideState,
  formData: FormData
): Promise<OverrideState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };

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

  try {
    await prisma.$transaction(async (tx) => {
      await forceReleaseFunds(tx, transaction, adminNotes);
      await logAdminAction(tx, {
        adminId: admin.id,
        action: "FORCE_RELEASE",
        targetType: "EscrowTransaction",
        targetId: transaction.id,
        previousValue: { status: transaction.status },
        newValue: { status: "COMPLETED" },
        notes: adminNotes,
      });
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not force-release" };
  }

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

export async function forceRefundAction(
  _prevState: OverrideState,
  formData: FormData
): Promise<OverrideState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };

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

  try {
    await prisma.$transaction(async (tx) => {
      await forceRefundFunds(tx, transaction, adminNotes);
      await markRefundPending(tx, transaction.id, transaction.totalPaid);
      await logAdminAction(tx, {
        adminId: admin.id,
        action: "FORCE_REFUND",
        targetType: "EscrowTransaction",
        targetId: transaction.id,
        previousValue: { status: transaction.status },
        newValue: { status: "REFUNDED" },
        notes: adminNotes,
      });
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not force-refund" };
  }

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
    console.error("[forceRefundAction] Paystack refund failed", message);
    if (isDuplicateRefundReference(message)) {
      await resolveUnclearRefund(transaction.id, refundRef, transaction.totalPaid, message);
    } else {
      await prisma.$transaction((tx) =>
        queueManualRefund(tx, transaction.id, transaction.totalPaid, message)
      );
    }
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
}

const userIdSchema = z.object({ userId: z.string().min(1) });

export async function verifyVendorAction(
  _prevState: UserActionState,
  formData: FormData
): Promise<UserActionState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };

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

/** Manual Naira credit/debit to a user's wallet — distinct from setCustomFeeAction's
 *  percentage-based fee override, so the two are never confused in the UI. */
export async function adjustWalletAction(
  _prevState: UserActionState,
  formData: FormData
): Promise<UserActionState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };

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

  try {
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
        adminId: admin.id,
        action: direction === "CREDIT" ? "CREDIT_WALLET" : "DEBIT_WALLET",
        targetType: "User",
        targetId: userId,
        previousValue: { walletBalance: target.walletBalance.toString() },
        newValue: { walletBalance: updated.walletBalance.toString() },
        notes: reason,
      });
    });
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

  const parsed = userIdSchema.safeParse({ userId: formData.get("userId") });
  if (!parsed.success) return { error: "Invalid user" };

  const target = await prisma.user.findUnique({ where: { id: parsed.data.userId } });
  if (!target) return { error: "User not found" };

  const newPassword = generateTempPassword();
  const passwordHash = await hashPassword(newPassword);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: target.id }, data: { passwordHash } });
    await logAdminAction(tx, {
      adminId: admin.id,
      action: "RESET_PASSWORD",
      targetType: "User",
      targetId: target.id,
      notes: "Admin generated a new temporary password",
    });
  });

  revalidatePath(`/dashboard/admin/users/${target.id}`);
  return { newPassword };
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
