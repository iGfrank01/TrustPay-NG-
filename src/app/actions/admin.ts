"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin } from "@/lib/session";
import {
  resolveDisputeForSeller,
  resolveDisputeReleaseToSeller,
  resolveDisputeForBuyer,
} from "@/lib/flows";
import { refundTransaction } from "@/lib/paystack";
import { nairaToKobo } from "@/lib/money";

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

  try {
    await refundTransaction(reference, nairaToKobo(transaction.itemAmount));
  } catch (err) {
    console.error("[resolveDisputeForSellerAction] Paystack refund failed", err);
  }

  try {
    await prisma.$transaction((tx) =>
      resolveDisputeForSeller(tx, transaction, adminNotes)
    );
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "Could not resolve dispute",
    };
  }

  revalidatePath("/dashboard/admin");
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
    await prisma.$transaction((tx) =>
      resolveDisputeReleaseToSeller(tx, transaction, adminNotes)
    );
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "Could not resolve dispute",
    };
  }

  revalidatePath("/dashboard/admin");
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

  await prisma.payoutRequest.update({
    where: { id },
    data: { status: "PAID", paidAt: new Date() },
  });

  revalidatePath("/dashboard/admin");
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
    await refundTransaction(reference);
  } catch (err) {
    console.error("[resolveDisputeForBuyerAction] Paystack refund failed", err);
  }

  try {
    await prisma.$transaction((tx) =>
      resolveDisputeForBuyer(tx, transaction, adminNotes)
    );
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "Could not resolve dispute",
    };
  }

  revalidatePath("/dashboard/admin");
  return { success: true };
}
