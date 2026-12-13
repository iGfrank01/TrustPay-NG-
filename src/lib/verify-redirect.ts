import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { verifyTransaction } from "@/lib/paystack";
import { generateDeliveryOtp } from "@/lib/otp";
import { nairaToKobo, formatNaira } from "@/lib/money";
import { getPlatformConfig } from "@/lib/config";
import { sendDeliveryOtpToBuyer, alertSellerOrderFunded } from "@/lib/notify";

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
 * Safe to call even if the webhook fires concurrently: the status flip is
 * claimed with a conditional `updateMany` (Security Rule #2, idempotent),
 * so only whichever request wins the race sends the OTP/alert, and both
 * requests return the same persisted, canonical transaction state either way.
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

  const { funded, won } = await prisma.$transaction(async (tx) => {
    const claim = await tx.escrowTransaction.updateMany({
      where: { id: transaction.id, status: "PENDING_PAYMENT" },
      data: {
        status: "FUNDED",
        fundedAt: new Date(),
        deliveryOtp: generateDeliveryOtp(),
      },
    });
    const current = await tx.escrowTransaction.findUniqueOrThrow({
      where: { id: transaction.id },
    });
    return { funded: current, won: claim.count > 0 };
  });

  if (won) {
    const config = await getPlatformConfig();
    const trackingUrl = `${process.env.NEXT_PUBLIC_APP_URL}/pay/${funded.reference}`;
    const amountFormatted = formatNaira(transaction.totalPaid);

    // buyerPhone/deliveryOtp are always set once FUNDED: Flow B's checkout
    // form saves buyerPhone before payment is initialized.
    await sendDeliveryOtpToBuyer({
      buyerPhone: funded.buyerPhone!,
      otp: funded.deliveryOtp!,
      reference: funded.reference,
      itemTitle: transaction.title,
      amountFormatted,
      platformName: config.platformName,
      trackingUrl,
    });
    await alertSellerOrderFunded({
      sellerEmail: transaction.seller.email,
      sellerPhone: transaction.seller.phone,
      reference: funded.reference,
      itemTitle: transaction.title,
      amountFormatted,
      platformName: config.platformName,
      trackingUrl,
    });
  }

  return { ...transaction, ...funded };
}
