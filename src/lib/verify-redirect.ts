import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { verifyTransaction } from "@/lib/paystack";
import { nairaToKobo, formatNaira } from "@/lib/money";
import { getPlatformConfig } from "@/lib/config";
import { sendDeliveryOtpToBuyer, alertSellerOrderFunded } from "@/lib/notify";
import { markFunded, EscrowFlowError } from "@/lib/flows";
import { decryptSecret } from "@/lib/secretCodec";
import { ensureBuyerLink } from "@/lib/buyerAuth";

type TransactionWithSeller = Prisma.EscrowTransactionGetPayload<{
  include: {
    seller: true;
    dispute: { include: { messages: true } };
  };
}>;

/**
 * Fallback for when Paystack's webhook is slow or never arrives: Paystack
 * redirects the buyer back to `callback_url` (`?trxref=...&reference=...`)
 * the instant checkout succeeds, often before the webhook has been
 * delivered. If the order is still PENDING_PAYMENT at that point, this
 * independently confirms the charge with Paystack's own verify endpoint
 * (never trusts the redirect alone — anyone could craft that URL) before
 * funding it the same way the webhook would.
 *
 * Safe to call even if the webhook fires concurrently: markFunded's own
 * atomic `updateMany` guard means only whichever caller wins the race sends
 * the OTP/alerts — the other catches EscrowFlowError and just re-reads the
 * already-funded row, so both return the same persisted, canonical state.
 */
export async function verifyPaymentOnRedirect(
  transaction: TransactionWithSeller
): Promise<TransactionWithSeller> {
  if (transaction.status !== "PENDING_PAYMENT") return transaction;

  let verified;
  try {
    // Paystack only knows this payment by the per-attempt reference we gave
    // it at checkout (see initializeEscrowPaymentAction) — fall back to the
    // internal reference for any order that predates that field.
    verified = await verifyTransaction(transaction.paystackReference ?? transaction.reference);
  } catch (err) {
    console.error("[verifyPaymentOnRedirect] Paystack verify failed", err);
    return transaction;
  }

  if (verified.status !== "success") return transaction;

  const expectedKobo = nairaToKobo(transaction.totalPaid);
  if (verified.amount < expectedKobo) {
    console.error(
      `[verifyPaymentOnRedirect] underpayment for ${transaction.reference}: got ${verified.amount} kobo, expected ${expectedKobo}`
    );
    return transaction;
  }

  let funded;
  let won = true;
  try {
    funded = await prisma.$transaction((tx) => markFunded(tx, transaction));
  } catch (err) {
    if (!(err instanceof EscrowFlowError)) throw err;
    // Lost the race to a concurrent funder (the webhook, most likely) —
    // benign; re-read the state it already committed.
    funded = await prisma.escrowTransaction.findUniqueOrThrow({
      where: { id: transaction.id },
    });
    won = false;
  }

  if (won) {
    const config = await getPlatformConfig();
    const appOrigin = process.env.NEXT_PUBLIC_APP_URL ?? "";
    const sellerTrackingUrl = `${appOrigin}/pay/${funded.reference}`;
    const buyerTrackingUrl = await ensureBuyerLink(funded, appOrigin);
    const amountFormatted = formatNaira(transaction.totalPaid);
    const otp = decryptSecret(funded.deliveryOtpEncrypted);

    // buyerPhone is always set once FUNDED: Flow B's checkout form saves it
    // before payment is initialized.
    await sendDeliveryOtpToBuyer({
      buyerPhone: funded.buyerPhone!,
      otp: otp!,
      reference: funded.reference,
      itemTitle: transaction.title,
      amountFormatted,
      platformName: config.platformName,
      trackingUrl: buyerTrackingUrl,
    });
    await alertSellerOrderFunded({
      sellerEmail: transaction.seller.email,
      sellerPhone: transaction.seller.phone,
      reference: funded.reference,
      itemTitle: transaction.title,
      amountFormatted,
      platformName: config.platformName,
      trackingUrl: sellerTrackingUrl,
    });
  }

  return { ...transaction, ...funded };
}
