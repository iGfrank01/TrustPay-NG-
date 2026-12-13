import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { verifyPaystackSignature } from "@/lib/paystack";
import { markFunded } from "@/lib/flows";
import { sendDeliveryOtpToBuyer, alertSellerOrderFunded } from "@/lib/notify";
import { getPlatformConfig } from "@/lib/config";
import { formatNaira } from "@/lib/money";

interface PaystackChargeSuccessData {
  id: number;
  reference: string;
  amount: number; // kobo
  status: string;
}

interface PaystackWebhookPayload {
  event: string;
  data: PaystackChargeSuccessData;
}

const PRISMA_UNIQUE_CONSTRAINT_ERROR = "P2002";

export async function POST(req: Request) {
  // Signature must be checked against the raw body bytes, so read as text
  // before any JSON parsing (Security & Financial Rule #1).
  const rawBody = await req.text();
  const signature = req.headers.get("x-paystack-signature");

  if (!verifyPaystackSignature(rawBody, signature)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  const payload = JSON.parse(rawBody) as PaystackWebhookPayload;
  const eventId = `${payload.event}:${payload.data.id}`;

  try {
    await processEvent(eventId, payload);
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === PRISMA_UNIQUE_CONSTRAINT_ERROR
    ) {
      // Same event delivered twice concurrently — already handled by the
      // other request (Security & Financial Rule #2: webhooks are idempotent).
      return NextResponse.json({ received: true });
    }
    console.error("[paystack webhook] processing failed", err);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}

async function processEvent(
  eventId: string,
  payload: PaystackWebhookPayload
) {
  const alreadyProcessed = await prisma.webhookEvent.findUnique({
    where: { eventId },
  });
  if (alreadyProcessed) return;

  if (payload.event !== "charge.success") {
    // Record and acknowledge events we don't act on, so Paystack stops retrying.
    await prisma.webhookEvent.create({
      data: {
        eventId,
        eventType: payload.event,
        payload: payload as unknown as Prisma.InputJsonValue,
      },
    });
    return;
  }

  const { reference, amount } = payload.data;

  // `reference` here is the per-attempt Paystack reference (see
  // initializeEscrowPaymentAction), not our stable internal one — match on
  // either, so older pre-migration orders (which used the internal
  // reference directly) still resolve too.
  const transaction = await prisma.escrowTransaction.findFirst({
    where: { OR: [{ paystackReference: reference }, { reference }] },
    include: { seller: true },
  });

  if (!transaction) {
    throw new Error(`Escrow transaction not found for Paystack reference ${reference}`);
  }

  if (transaction.status !== "PENDING_PAYMENT") {
    // Already funded (or moved past it) — nothing to do, just record the event.
    await prisma.webhookEvent.create({
      data: {
        eventId,
        eventType: payload.event,
        payload: payload as unknown as Prisma.InputJsonValue,
      },
    });
    return;
  }

  const expectedKobo = transaction.totalPaid.mul(100).round().toNumber();
  if (amount < expectedKobo) {
    throw new Error(
      `Underpayment for ${reference}: got ${amount} kobo, expected ${expectedKobo}`
    );
  }

  const funded = await prisma.$transaction(async (tx) => {
    await tx.webhookEvent.create({
      data: {
        eventId,
        eventType: payload.event,
        payload: payload as unknown as Prisma.InputJsonValue,
      },
    });
    return markFunded(tx, transaction);
  });

  const config = await getPlatformConfig();
  // Always the stable internal reference here, never the per-attempt
  // Paystack one above — this is what `/pay/[reference]` actually expects.
  const trackingUrl = `${process.env.NEXT_PUBLIC_APP_URL}/pay/${transaction.reference}`;
  const amountFormatted = formatNaira(transaction.totalPaid);

  // buyerPhone/deliveryOtp are always set by the time a transaction is
  // FUNDED: Flow B's checkout form saves buyerPhone before payment is
  // initialized, and markFunded() always generates deliveryOtp.
  await sendDeliveryOtpToBuyer({
    buyerPhone: funded.buyerPhone!,
    otp: funded.deliveryOtp!,
    reference: transaction.reference,
    itemTitle: transaction.title,
    amountFormatted,
    platformName: config.platformName,
    trackingUrl,
  });
  await alertSellerOrderFunded({
    sellerEmail: transaction.seller.email,
    sellerPhone: transaction.seller.phone,
    reference: transaction.reference,
    itemTitle: transaction.title,
    amountFormatted,
    platformName: config.platformName,
    trackingUrl,
  });
}
