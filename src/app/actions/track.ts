"use server";

import { z } from "zod";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { normalizeNigerianPhone } from "@/lib/phone";
import { checkRateLimit, ipBucket, getClientIp, RATE_LIMIT_MESSAGE } from "@/lib/rateLimit";
import { ensureBuyerLink } from "@/lib/buyerAuth";
import { getAppOrigin } from "@/lib/url";
import { getPlatformConfig } from "@/lib/config";
import { sendOrderTrackingLinksSms } from "@/lib/notify";

export interface TrackOrderState {
  error?: string;
  // Set once multiple orders matched a phone number and we've texted the
  // private links instead of listing any order data back in this response.
  sentToPhone?: boolean;
}

const trackSchema = z.object({
  query: z.string().min(3, "Enter your order reference or phone number"),
});

export async function trackOrderAction(
  _prevState: TrackOrderState,
  formData: FormData
): Promise<TrackOrderState> {
  const ip = await getClientIp();
  const rl = await checkRateLimit(ipBucket("order-tracking", ip), 15, 60);
  if (!rl.allowed) return { error: RATE_LIMIT_MESSAGE };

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
    select: { id: true, reference: true, buyerTokenEncrypted: true },
  });

  if (matches.length === 0) {
    return { error: "No orders found for that reference or phone number." };
  }
  if (matches.length === 1) {
    redirect(`/pay/${matches[0].reference}`);
  }

  // Multiple matches: never list order titles/amounts/status to whoever
  // typed this phone number — text the private per-order links to that
  // phone instead, each carrying the buyer's own identity token.
  const appOrigin = await getAppOrigin();
  const config = await getPlatformConfig();
  const links = await Promise.all(matches.map((m) => ensureBuyerLink(m, appOrigin)));
  await sendOrderTrackingLinksSms({ phone, links, platformName: config.platformName });

  return { sentToPhone: true };
}
