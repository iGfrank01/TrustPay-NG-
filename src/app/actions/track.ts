"use server";

import { z } from "zod";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { normalizeNigerianPhone } from "@/lib/phone";

export interface TrackOrderState {
  error?: string;
  matches?: {
    reference: string;
    title: string;
    status: string;
    itemAmount: string;
  }[];
}

const trackSchema = z.object({
  query: z.string().min(3, "Enter your order reference or phone number"),
});

/** Looks up an order by its TRX-... reference or the buyer's phone number
 *  used at checkout. A single match goes straight to its tracking page; a
 *  phone number with several orders returns a pickable list instead. */
export async function trackOrderAction(
  _prevState: TrackOrderState,
  formData: FormData
): Promise<TrackOrderState> {
  const parsed = trackSchema.safeParse({ query: formData.get("query") });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const raw = parsed.data.query.trim();

  if (/^trx-/i.test(raw)) {
    const transaction = await prisma.escrowTransaction.findUnique({
      where: { reference: raw.toUpperCase() },
      select: { reference: true },
    });
    if (!transaction) {
      return { error: "No order found with that reference. Check it and try again." };
    }
    redirect(`/pay/${transaction.reference}`);
  }

  const phone = normalizeNigerianPhone(raw);
  const matches = await prisma.escrowTransaction.findMany({
    where: { buyerPhone: phone },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: { reference: true, title: true, status: true, itemAmount: true },
  });

  if (matches.length === 0) {
    return { error: "No orders found for that reference or phone number." };
  }
  if (matches.length === 1) {
    redirect(`/pay/${matches[0].reference}`);
  }

  return {
    matches: matches.map((m) => ({
      reference: m.reference,
      title: m.title,
      status: m.status,
      itemAmount: m.itemAmount.toString(),
    })),
  };
}
