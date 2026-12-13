import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { releaseFunds, EscrowFlowError } from "@/lib/flows";
import { splitFee } from "@/lib/escrow";
import { formatNaira } from "@/lib/money";
import { getPlatformConfig } from "@/lib/config";
import { alertSellerFundsReleased, alertBuyerFundsReleased } from "@/lib/notify";
import { getAppOrigin } from "@/lib/url";

/**
 * Flow D's 24h auto-release: finds every DELIVERED_PENDING order whose
 * inspection window has passed with no dispute raised (a dispute flips
 * status to DISPUTED, which this query naturally excludes) and releases
 * funds for each. Meant to be hit by an external scheduler (Vercel Cron,
 * cron-job.org, etc.) every few minutes — see vercel.json.
 */
async function runAutoRelease(authHeader: string | null) {
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    return NextResponse.json(
      { error: "CRON_SECRET is not configured" },
      { status: 500 }
    );
  }
  if (authHeader !== `Bearer ${expected}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const due = await prisma.escrowTransaction.findMany({
    where: { status: "DELIVERED_PENDING", autoReleaseAt: { lte: new Date() } },
    include: { seller: true },
  });

  const config = await getPlatformConfig();
  const appOrigin = await getAppOrigin();
  const released: string[] = [];
  const failed: { reference: string; error: string }[] = [];

  for (const transaction of due) {
    try {
      await prisma.$transaction((tx) => releaseFunds(tx, transaction));

      const { sellerShare } = splitFee(transaction.escrowFee, transaction.feePayer);
      const payout = transaction.itemAmount.add(transaction.deliveryFee).sub(sellerShare);
      const trackingUrl = `${appOrigin}/pay/${transaction.reference}`;
      await Promise.all([
        alertSellerFundsReleased({
          sellerEmail: transaction.seller.email,
          sellerPhone: transaction.seller.phone,
          reference: transaction.reference,
          itemTitle: transaction.title,
          payoutFormatted: formatNaira(payout),
          platformName: config.platformName,
          trackingUrl,
        }),
        transaction.buyerPhone
          ? alertBuyerFundsReleased({
              buyerPhone: transaction.buyerPhone,
              reference: transaction.reference,
              itemTitle: transaction.title,
              amountFormatted: formatNaira(transaction.totalPaid),
              platformName: config.platformName,
              trackingUrl,
            })
          : Promise.resolve(),
      ]);

      released.push(transaction.reference);
    } catch (err) {
      failed.push({
        reference: transaction.reference,
        error:
          err instanceof EscrowFlowError || err instanceof Error
            ? err.message
            : "Unknown error",
      });
    }
  }

  return NextResponse.json({ checked: due.length, released, failed });
}

export async function POST(req: Request) {
  return runAutoRelease(req.headers.get("authorization"));
}

// Vercel Cron sends GET with the Authorization header auto-injected from
// CRON_SECRET; a `?secret=` query param is also accepted for manual/browser
// testing against a non-Vercel scheduler.
export async function GET(req: Request) {
  const headerAuth = req.headers.get("authorization");
  if (headerAuth) return runAutoRelease(headerAuth);

  const secret = new URL(req.url).searchParams.get("secret");
  return runAutoRelease(secret ? `Bearer ${secret}` : null);
}
