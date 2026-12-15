"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma, type User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentSeller } from "@/lib/session";
import { calculateFees, splitFee, getSellerOrderCap } from "@/lib/escrow";
import { generateReference } from "@/lib/reference";
import { nairaToKobo, koboToNaira, formatNaira } from "@/lib/money";
import { getPlatformConfig, resolveSellerFeePercent } from "@/lib/config";
import { saveDispatchProof, saveDispatchProofs, saveDisputeEvidence, saveBuyerReceiptProof } from "@/lib/upload";
import { getAppOrigin } from "@/lib/url";
import { hashPassword, verifyPassword } from "@/lib/password";
import { generateWithdrawalOtp } from "@/lib/otp";
import { normalizeNigerianPhone } from "@/lib/phone";
import { namesMatch } from "@/lib/nameMatch";
import { DISPUTE_REASONS, DISPUTE_REASON_LABEL } from "@/lib/status";
import {
  queueManualRefund,
  markRefundPending,
  markRefundOutcome,
  refundReferenceFor,
  isDuplicateRefundReference,
  resolveUnclearRefund,
} from "@/lib/refund";
import { generateBuyerToken, generateDeliveryOtpSecret, decryptSecret, MAX_OTP_ATTEMPTS } from "@/lib/secretCodec";
import { setBuyerTokenCookie, isBuyerAuthenticated, ensureBuyerLink, buyerTokenExpiry } from "@/lib/buyerAuth";
import { checkRateLimit, ipBucket, getClientIp, RATE_LIMIT_MESSAGE } from "@/lib/rateLimit";
import {
  markFunded,
  markDispatched,
  verifyDelivery,
  releaseFunds,
  raiseDispute,
  resolveDisputeReleaseToSeller,
  resolveDisputeForBuyer,
  buyerAuthorizeReceipt,
  claimAuthorizedRelease,
} from "@/lib/flows";
import {
  sendDeliveryOtpToBuyer,
  alertSellerOrderFunded,
  alertBuyerOrderDispatched,
  alertSellerFundsReleased,
  alertBuyerFundsReleased,
  alertSellerBuyerAuthorized,
  alertSellerDisputeOpened,
  alertAdminDisputeOpened,
  sendWithdrawalOtp,
} from "@/lib/notify";
import {
  initializeTransaction,
  resolveAccountNumber,
  createTransferRecipient,
  initiateTransfer,
  verifyTransferStatus,
  refundTransaction,
  TEST_BANK_CODE,
  isPaystackTestMode,
  STARTER_BUSINESS_REJECTION,
} from "@/lib/paystack";

const MAX_REFERENCE_RETRIES = 5;

// ---------------------------------------------------------------------------
// Flow A: Create Escrow Link (seller)
// ---------------------------------------------------------------------------

const createLinkSchema = z.object({
  title: z.string().min(3, "Title is too short"),
  description: z.string().min(3, "Describe the item's condition/specs"),
  itemAmount: z.coerce.number().positive("Enter a valid price"),
  deliveryFee: z.coerce.number().min(0, "Enter a valid delivery fee"),
  feePayer: z.enum(["SELLER", "BUYER", "SPLIT"]),
  paymentMode: z.enum(["FULL", "DEPOSIT"]).default("FULL"),
  depositPercent: z.coerce.number().int().min(1).max(99).optional(),
});

export interface CreateLinkState {
  error?: string;
  reference?: string;
}

export async function createEscrowLinkAction(
  _prevState: CreateLinkState,
  formData: FormData
): Promise<CreateLinkState> {
  const seller = await getCurrentSeller();
  if (!seller) return { error: "Please sign in as a seller" };
  if (seller.isSuspended) {
    return {
      error:
        seller.suspendedReason ??
        "Your account has been suspended. Contact support.",
    };
  }

  const parsed = createLinkSchema.safeParse({
    title: formData.get("title"),
    description: formData.get("description"),
    itemAmount: formData.get("itemAmount"),
    deliveryFee: formData.get("deliveryFee"),
    feePayer: formData.get("feePayer"),
    paymentMode: formData.get("paymentMode") || "FULL",
    depositPercent: formData.get("depositPercent") || undefined,
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const { title, description, itemAmount, deliveryFee, feePayer, paymentMode } =
    parsed.data;

  const config = await getPlatformConfig();
  const minOrder = koboToNaira(config.minOrderAmountKobo);
  const maxOrder = config.maxOrderAmountNaira;
  if (itemAmount < minOrder || itemAmount > maxOrder) {
    return {
      error: `Item price must be between ${formatNaira(minOrder)} and ${formatNaira(maxOrder)}`,
    };
  }

  const tierCap = getSellerOrderCap(seller.kycTier, config);
  if (itemAmount > tierCap) {
    const nextTier = seller.kycTier >= 2 ? 3 : 2;
    const nextTierCap =
      nextTier === 3 ? config.maxOrderAmountNaira : config.tier2MaxOrderNaira;
    const nextTierRequirement = nextTier === 3 ? "CAC Business Reg" : "NIN/BVN";
    return {
      error: `Your Tier ${seller.kycTier} account supports orders up to ${formatNaira(
        tierCap
      )}. Upgrade to Tier ${nextTier} (${nextTierRequirement}) in Account Settings to unlock up to ${formatNaira(
        nextTierCap
      )}.`,
    };
  }

  if (paymentMode === "DEPOSIT" && !config.allowDepositMode) {
    return { error: "Commitment Deposit checkout is currently disabled" };
  }

  const depositPercent =
    paymentMode === "DEPOSIT" ? parsed.data.depositPercent ?? config.defaultDepositPercent : 100;
  if (paymentMode === "DEPOSIT" && (depositPercent < 1 || depositPercent > 99)) {
    return { error: "Deposit percent must be between 1% and 99%" };
  }

  // The fee base: in DEPOSIT mode the platform only escrows (and charges a fee
  // on) the deposit slice — the remaining item balance is paid directly to
  // the seller on delivery and never touches escrow.
  const feeBaseAmount =
    paymentMode === "DEPOSIT"
      ? Math.round(itemAmount * (depositPercent / 100) * 100) / 100
      : itemAmount;

  const feePercent = resolveSellerFeePercent(seller, config);
  const fees = calculateFees(feeBaseAmount, deliveryFee, feePayer, {
    feePercent,
    minFeeKobo: config.minEscrowFeeKobo,
    maxFeeKobo: config.maxEscrowFeeKobo,
  });

  const balanceOnDelivery =
    paymentMode === "DEPOSIT" ? Math.round((itemAmount - feeBaseAmount) * 100) / 100 : null;

  for (let attempt = 0; attempt < MAX_REFERENCE_RETRIES; attempt++) {
    try {
      const transaction = await prisma.escrowTransaction.create({
        data: {
          reference: generateReference(),
          title,
          description,
          itemAmount,
          deliveryFee,
          escrowFee: fees.escrowFee,
          feePercentApplied: fees.feePercentApplied,
          feePayer,
          totalPaid: fees.totalPaid,
          paymentMode,
          depositPercent,
          upfrontAmountKobo: paymentMode === "DEPOSIT" ? nairaToKobo(fees.totalPaid) : null,
          balanceOnDeliveryKobo:
            balanceOnDelivery !== null ? nairaToKobo(balanceOnDelivery) : null,
          sellerId: seller.id,
        },
      });
      revalidatePath("/dashboard/seller");
      return { reference: transaction.reference };
    } catch (err) {
      const isReferenceCollision =
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002";
      if (!isReferenceCollision) throw err;
      // extremely unlikely with a 5-digit space, but retry rather than fail the seller's request
    }
  }

  return { error: "Could not generate a unique link, please try again" };
}

// ---------------------------------------------------------------------------
// Flow B: Fund Escrow (buyer) — checkout form + Paystack initialization
// ---------------------------------------------------------------------------

const checkoutSchema = z.object({
  reference: z.string(),
  buyerName: z.string().min(2, "Enter your name"),
  buyerPhone: z
    .string()
    .regex(/^(\+234|0)[789][01]\d{8}$/, "Enter a valid Nigerian phone number"),
  deliveryAddress: z.string().min(5, "Enter your delivery address"),
  buyerBankCode: z.string().min(1, "Select your refund bank"),
  buyerBankName: z.string().min(1, "Select your refund bank"),
  buyerAccountNumber: z
    .string()
    .regex(/^\d{10}$/, "Enter a valid 10-digit account number"),
});

export interface CheckoutState {
  error?: string;
}

/** Live preview for the buyer checkout form's bank field — resolves an
 *  account number to its verified name as the buyer types, so they can see
 *  (and fix) a mismatch before ever submitting. The server action below
 *  re-resolves independently at submit time; this is never trusted on its own. */
export async function resolveBuyerBankAccountAction(
  bankCode: string,
  accountNumber: string
): Promise<{ accountName?: string; error?: string }> {
  const ip = await getClientIp();
  const rl = await checkRateLimit(ipBucket("bank-lookup", ip), 20, 60);
  if (!rl.allowed) return { error: RATE_LIMIT_MESSAGE };

  if (!bankCode) return { error: "Select your bank" };
  if (!/^\d{10}$/.test(accountNumber)) {
    return { error: "Enter a valid 10-digit account number" };
  }
  try {
    const resolved = await resolveAccountNumber(accountNumber, bankCode);
    return { accountName: resolved.account_name };
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "Could not verify that account. Check the details and try again.",
    };
  }
}

async function saveBuyerDetails(formData: FormData) {
  const parsed = checkoutSchema.safeParse({
    reference: formData.get("reference"),
    buyerName: formData.get("buyerName"),
    buyerPhone: formData.get("buyerPhone"),
    deliveryAddress: formData.get("deliveryAddress"),
    buyerBankCode: formData.get("buyerBankCode"),
    buyerBankName: formData.get("buyerBankName"),
    buyerAccountNumber: formData.get("buyerAccountNumber"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const {
    reference,
    buyerName,
    deliveryAddress,
    buyerBankCode,
    buyerBankName,
    buyerAccountNumber,
  } = parsed.data;
  const buyerPhone = normalizeNigerianPhone(parsed.data.buyerPhone);

  const transaction = await prisma.escrowTransaction.findUnique({
    where: { reference },
    include: { seller: true },
  });
  if (!transaction) return { error: "Order not found" };
  if (transaction.status !== "PENDING_PAYMENT") {
    return { error: "This order has already been paid for" };
  }

  // Never trust a client-resolved account name — re-resolve independently
  // against Paystack so a tampered hidden field can't forge a name match.
  let buyerAccountName: string;
  try {
    const resolved = await resolveAccountNumber(buyerAccountNumber, buyerBankCode);
    buyerAccountName = resolved.account_name;
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "Could not verify that refund bank account. Check the details and try again.",
    };
  }

  // "001" only ever resolves (above) in Paystack test mode, to a fixed stub
  // name that can never genuinely match a real buyer's name — skip the
  // strict check there so local/staging checkout testing isn't blocked.
  const isTestBank = buyerBankCode === TEST_BANK_CODE && isPaystackTestMode();
  if (!isTestBank && !namesMatch(buyerName, buyerAccountName)) {
    return {
      error:
        "Your full name must match the verified bank account name so refunds can only be sent back to you.",
    };
  }

  // Issue a fresh per-order buyer identity token every time checkout details
  // are (re)saved — the caller sets the matching cookie right after this
  // succeeds, so there's no window where an old cookie and a stale token
  // could disagree.
  const buyerToken = generateBuyerToken();

  const updated = await prisma.escrowTransaction.update({
    where: { reference },
    data: {
      buyerName,
      buyerPhone,
      deliveryAddress,
      buyerBankCode,
      buyerBankName,
      buyerAccountNumber,
      buyerAccountName,
      buyerTokenHash: buyerToken.hash,
      buyerTokenEncrypted: buyerToken.encrypted,
      buyerTokenExpiresAt: buyerTokenExpiry(),
    },
    include: { seller: true },
  });

  return { transaction: updated, buyerToken: buyerToken.raw };
}

export async function initializeEscrowPaymentAction(
  _prevState: CheckoutState,
  formData: FormData
): Promise<CheckoutState> {
  const result = await saveBuyerDetails(formData);
  if ("error" in result) return result;

  const { transaction, buyerToken } = result;
  await setBuyerTokenCookie(transaction.reference, buyerToken);

  // Paystack requires an email; Flow B deliberately only collects phone, so
  // synthesize one from the phone number purely as a Paystack-side key.
  // buyerPhone is stored normalized as "+234..." — strip the "+" since it's
  // not a valid email local-part character.
  const syntheticEmail = `${transaction.buyerPhone!.replace(/^\+/, "")}@buyer.trustpay.ng`;

  // A fresh, unique reference per checkout *attempt*: Paystack rejects a
  // reused reference with "Duplicate Transaction Reference" if the buyer
  // closes the checkout window and retries on the same order, since
  // transaction.reference never changes across attempts.
  const paystackReference = `${transaction.reference}-${Date.now().toString(36)}`;
  await prisma.escrowTransaction.update({
    where: { reference: transaction.reference },
    data: { paystackReference },
  });

  const appOrigin = await getAppOrigin();
  // ?t= survives even if Paystack's redirect chain lands on a different
  // device/browser than the one that filled out checkout — /pay/[reference]
  // forwards it to /api/buyer-link to re-establish the cookie there too.
  const callbackUrl = `${appOrigin}/pay/${transaction.reference}?t=${buyerToken}`;

  let authorizationUrl: string;
  try {
    const init = await initializeTransaction({
      email: syntheticEmail,
      amountKobo: nairaToKobo(transaction.totalPaid),
      reference: paystackReference,
      callbackUrl,
      metadata: { reference: transaction.reference },
    });
    authorizationUrl = init.authorization_url;
  } catch (err) {
    console.error("[initializeEscrowPaymentAction] Paystack error", err);
    return {
      error:
        err instanceof Error && err.message
          ? err.message
          : "Could not start payment. Please try again shortly.",
    };
  }

  redirect(authorizationUrl);
}

/** Dev-only: bypasses Paystack entirely and applies the same effect the
 *  webhook would on `charge.success`, so the full escrow flow is testable
 *  without live Paystack keys. */
export async function devSimulatePaymentAction(
  _prevState: CheckoutState,
  formData: FormData
): Promise<CheckoutState> {
  if (process.env.NODE_ENV !== "development") {
    return { error: "Not available" };
  }

  const result = await saveBuyerDetails(formData);
  if ("error" in result) return result;

  const { transaction, buyerToken } = result;
  await setBuyerTokenCookie(transaction.reference, buyerToken);
  const funded = await prisma.$transaction((tx) => markFunded(tx, transaction));

  const config = await getPlatformConfig();
  const appOrigin = process.env.NEXT_PUBLIC_APP_URL ?? "";
  const trackingUrl = `${appOrigin}/pay/${funded.reference}?t=${buyerToken}`;
  const amountFormatted = formatNaira(transaction.totalPaid);
  const otp = decryptSecret(funded.deliveryOtpEncrypted);

  await sendDeliveryOtpToBuyer({
    buyerPhone: funded.buyerPhone!,
    otp: otp!,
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
    trackingUrl: `${appOrigin}/pay/${funded.reference}`,
  });

  revalidatePath(`/pay/${transaction.reference}`);
  redirect(`/pay/${transaction.reference}?t=${buyerToken}`);
}

// ---------------------------------------------------------------------------
// Flow C: Dispatch & Delivery
// ---------------------------------------------------------------------------

export interface DispatchState {
  error?: string;
}

const MAX_DISPATCH_PHOTOS = 5;

export async function markDispatchedAction(
  _prevState: DispatchState,
  formData: FormData
): Promise<DispatchState> {
  const seller = await getCurrentSeller();
  if (!seller) return { error: "Please sign in as a seller" };

  const reference = formData.get("reference");
  const photoFiles = formData
    .getAll("photos")
    .filter((f): f is File => f instanceof File && f.size > 0);
  const videoRaw = formData.get("video");
  const videoFile = videoRaw instanceof File && videoRaw.size > 0 ? videoRaw : null;

  const DISPATCH_PROOF_REQUIRED_ERROR =
    "Dispatch proof is required. Please upload at least one photo of the packaged item, or a handover video, before marking as dispatched.";

  if (typeof reference !== "string") return { error: "Missing order reference" };
  // At least one photo OR a video unlocks dispatch — a seller who only
  // recorded a handover video should never be stuck behind a photo
  // requirement they didn't attach.
  if (photoFiles.length === 0 && !videoFile) {
    return { error: DISPATCH_PROOF_REQUIRED_ERROR };
  }
  if (photoFiles.length > MAX_DISPATCH_PHOTOS) {
    return { error: `Please upload at most ${MAX_DISPATCH_PHOTOS} photos.` };
  }

  const transaction = await prisma.escrowTransaction.findUnique({
    where: { reference },
  });
  if (!transaction) return { error: "Order not found" };
  if (transaction.sellerId !== seller.id) return { error: "Not your order" };
  if (transaction.status !== "FUNDED") {
    return { error: `Cannot dispatch an order with status ${transaction.status}` };
  }

  let dispatchProofUrls: string[];
  let dispatchVideoUrl: string | null = null;
  try {
    dispatchProofUrls =
      photoFiles.length > 0 ? await saveDispatchProofs(photoFiles, reference, transaction.id) : [];
    if (videoFile) {
      dispatchVideoUrl = await saveDispatchProof(videoFile, reference, transaction.id);
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Upload failed" };
  }
  if (dispatchProofUrls.length === 0 && !dispatchVideoUrl) {
    return { error: DISPATCH_PROOF_REQUIRED_ERROR };
  }

  try {
    await prisma.$transaction((tx) =>
      markDispatched(tx, transaction, {
        dispatchProofUrl: dispatchProofUrls[0] ?? null,
        dispatchProofUrls,
        dispatchVideoUrl,
      })
    );
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not mark as dispatched" };
  }

  const config = await getPlatformConfig();
  const trackingUrl = await ensureBuyerLink(transaction, await getAppOrigin());
  await alertBuyerOrderDispatched({
    buyerPhone: transaction.buyerPhone!,
    reference: transaction.reference,
    itemTitle: transaction.title,
    platformName: config.platformName,
    trackingUrl,
  });

  revalidatePath("/dashboard/seller");
  return {};
}

export interface VerifyOtpState {
  error?: string;
  success?: boolean;
}

/** Flow C (handover): rider or seller enters the buyer's delivery code. */
export async function verifyDeliveryOtpAction(
  _prevState: VerifyOtpState,
  formData: FormData
): Promise<VerifyOtpState> {
  const reference = formData.get("reference");
  const otp = formData.get("otp");

  if (typeof reference !== "string" || typeof otp !== "string") {
    return { error: "Invalid submission" };
  }

  // Defense in depth alongside the per-order 5-wrong-tries voiding in
  // verifyDelivery: an IP throttle too, so brute-forcing the 4-digit space
  // across many different orders (or many resend cycles on one order) from
  // a single source is also slowed down.
  const ip = await getClientIp();
  const rl = await checkRateLimit(ipBucket("verify-delivery-otp", ip), 20, 60);
  if (!rl.allowed) return { error: RATE_LIMIT_MESSAGE };

  const transaction = await prisma.escrowTransaction.findUnique({
    where: { reference },
  });
  if (!transaction) return { error: "Order not found" };

  const config = await getPlatformConfig();

  try {
    await prisma.$transaction((tx) =>
      verifyDelivery(tx, transaction, otp, config.autoReleaseHours)
    );
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Verification failed" };
  }

  revalidatePath(`/pay/${reference}`);
  return { success: true };
}

/** Buyer-triggered reissue of the delivery code — needed once 5 wrong rider/
 *  seller attempts void it (see verifyDelivery in flows.ts), so the order
 *  isn't permanently stuck. Buyer-token gated: only the buyer should be able
 *  to invalidate the old code and mint a fresh one. */
export async function resendDeliveryOtpAction(
  _prevState: VerifyOtpState,
  formData: FormData
): Promise<VerifyOtpState> {
  const reference = formData.get("reference");
  if (typeof reference !== "string") return { error: "Invalid submission" };

  const transaction = await prisma.escrowTransaction.findUnique({ where: { reference } });
  if (!transaction) return { error: "Order not found" };
  if (!(await isBuyerAuthenticated(reference, transaction))) {
    return { error: "This action is only available from your private order link." };
  }
  if (transaction.status !== "DISPATCHED") {
    return { error: "A new code can only be requested while the order is in transit" };
  }

  const otp = generateDeliveryOtpSecret();
  const updated = await prisma.escrowTransaction.update({
    where: { id: transaction.id },
    data: {
      deliveryOtpHash: otp.hash,
      deliveryOtpEncrypted: otp.encrypted,
      deliveryOtpAttempts: 0,
    },
  });

  const config = await getPlatformConfig();
  const appOrigin = await getAppOrigin();
  const trackingUrl = await ensureBuyerLink(updated, appOrigin);
  await sendDeliveryOtpToBuyer({
    buyerPhone: transaction.buyerPhone!,
    otp: otp.raw,
    reference: transaction.reference,
    itemTitle: transaction.title,
    amountFormatted: formatNaira(transaction.totalPaid),
    platformName: config.platformName,
    trackingUrl,
  });

  revalidatePath(`/pay/${reference}`);
  return { success: true };
}

export interface AuthorizeReceiptState {
  error?: string;
  success?: boolean;
}

/**
 * 1-tap handshake (buyer side): buyer self-confirms receipt directly from
 * /pay/[reference] while DISPATCHED. No seller auth needed — this is the
 * buyer's own order page. Does not move money; just flags the order so the
 * seller can claim instantly instead of waiting on OTP + 24h inspection.
 */
export async function buyerAuthorizeReleaseAction(
  _prevState: AuthorizeReceiptState,
  formData: FormData
): Promise<AuthorizeReceiptState> {
  const reference = formData.get("reference");
  const file = formData.get("proof");
  if (typeof reference !== "string") return { error: "Invalid submission" };

  const transaction = await prisma.escrowTransaction.findUnique({
    where: { reference },
    include: { seller: true },
  });
  if (!transaction) return { error: "Order not found" };
  if (!(await isBuyerAuthenticated(reference, transaction))) {
    return { error: "This action is only available from your private order link." };
  }

  const wasAlreadyAuthorized = Boolean(transaction.buyerAuthorizedAt);

  let buyerProofUrl = transaction.buyerProofUrl;
  if (!wasAlreadyAuthorized) {
    if (!(file instanceof File) || file.size === 0) {
      return {
        error:
          "Please upload a photo of the item you received before releasing funds.",
      };
    }
    try {
      buyerProofUrl = await saveBuyerReceiptProof(file, reference, transaction.id);
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Upload failed" };
    }
  }

  const ip = await getClientIp();

  try {
    await prisma.$transaction((tx) =>
      buyerAuthorizeReceipt(tx, transaction, ip, buyerProofUrl)
    );
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not authorize release" };
  }

  // Only notify the first time (idempotent re-submits shouldn't re-alert the seller).
  if (!wasAlreadyAuthorized) {
    const config = await getPlatformConfig();
    await alertSellerBuyerAuthorized({
      sellerEmail: transaction.seller.email,
      sellerPhone: transaction.seller.phone,
      reference: transaction.reference,
      itemTitle: transaction.title,
      platformName: config.platformName,
      trackingUrl: `${await getAppOrigin()}/dashboard/seller/orders`,
    });
  }

  revalidatePath(`/pay/${reference}`);
  revalidatePath("/dashboard/seller/orders");
  revalidatePath(`/verify-delivery/${reference}`);
  return { success: true };
}

/**
 * 1-tap handshake (seller side): seller claims funds the instant the buyer
 * has self-authorized — no OTP typing required. Requires seller ownership
 * since this credits that seller's own wallet without re-checking the OTP.
 */
export async function claimAuthorizedReleaseAction(
  _prevState: ReleaseState,
  formData: FormData
): Promise<ReleaseState> {
  const seller = await getCurrentSeller();
  if (!seller) return { error: "Please sign in as a seller" };

  const reference = formData.get("reference");
  if (typeof reference !== "string") return { error: "Invalid submission" };

  const transaction = await prisma.escrowTransaction.findUnique({
    where: { reference },
    include: { seller: true },
  });
  if (!transaction) return { error: "Order not found" };
  if (transaction.sellerId !== seller.id) return { error: "Not your order" };

  try {
    await prisma.$transaction((tx) => claimAuthorizedRelease(tx, transaction));
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not release funds" };
  }

  const config = await getPlatformConfig();
  const { sellerShare } = splitFee(transaction.escrowFee, transaction.feePayer);
  const payout = transaction.itemAmount.add(transaction.deliveryFee).sub(sellerShare);
  const appOrigin = await getAppOrigin();
  const sellerTrackingUrl = `${appOrigin}/pay/${transaction.reference}`;

  await Promise.all([
    alertSellerFundsReleased({
      sellerEmail: transaction.seller.email,
      sellerPhone: transaction.seller.phone,
      reference: transaction.reference,
      itemTitle: transaction.title,
      payoutFormatted: formatNaira(payout),
      platformName: config.platformName,
      trackingUrl: sellerTrackingUrl,
    }),
    transaction.buyerPhone
      ? ensureBuyerLink(transaction, appOrigin).then((buyerTrackingUrl) =>
          alertBuyerFundsReleased({
            buyerPhone: transaction.buyerPhone!,
            reference: transaction.reference,
            itemTitle: transaction.title,
            amountFormatted: formatNaira(transaction.totalPaid),
            platformName: config.platformName,
            trackingUrl: buyerTrackingUrl,
          })
        )
      : Promise.resolve(),
  ]);

  revalidatePath("/dashboard/seller/orders");
  revalidatePath(`/pay/${reference}`);
  revalidatePath(`/verify-delivery/${reference}`);
  return {};
}

// ---------------------------------------------------------------------------
// Flow D: Release & Payout
// ---------------------------------------------------------------------------

export interface ReleaseState {
  error?: string;
}

/** Buyer confirms the item before the 24h timer expires. */
export async function confirmAndReleaseAction(
  _prevState: ReleaseState,
  formData: FormData
): Promise<ReleaseState> {
  const reference = formData.get("reference");
  if (typeof reference !== "string") return { error: "Invalid submission" };

  const transaction = await prisma.escrowTransaction.findUnique({
    where: { reference },
    include: { seller: true },
  });
  if (!transaction) return { error: "Order not found" };
  if (!(await isBuyerAuthenticated(reference, transaction))) {
    return { error: "This action is only available from your private order link." };
  }

  try {
    await prisma.$transaction((tx) => releaseFunds(tx, transaction));
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not release funds" };
  }

  const config = await getPlatformConfig();
  const { sellerShare } = splitFee(transaction.escrowFee, transaction.feePayer);
  const payout = transaction.itemAmount.add(transaction.deliveryFee).sub(sellerShare);
  const appOrigin = await getAppOrigin();
  const sellerTrackingUrl = `${appOrigin}/pay/${transaction.reference}`;

  await Promise.all([
    alertSellerFundsReleased({
      sellerEmail: transaction.seller.email,
      sellerPhone: transaction.seller.phone,
      reference: transaction.reference,
      itemTitle: transaction.title,
      payoutFormatted: formatNaira(payout),
      platformName: config.platformName,
      trackingUrl: sellerTrackingUrl,
    }),
    transaction.buyerPhone
      ? ensureBuyerLink(transaction, appOrigin).then((buyerTrackingUrl) =>
          alertBuyerFundsReleased({
            buyerPhone: transaction.buyerPhone!,
            reference: transaction.reference,
            itemTitle: transaction.title,
            amountFormatted: formatNaira(transaction.totalPaid),
            platformName: config.platformName,
            trackingUrl: buyerTrackingUrl,
          })
        )
      : Promise.resolve(),
  ]);

  revalidatePath(`/pay/${reference}`);
  return {};
}

// ---------------------------------------------------------------------------
// Flow E: buyer reports a problem during the inspection window
// ---------------------------------------------------------------------------

const disputeSchema = z.object({
  reference: z.string(),
  reason: z.enum(DISPUTE_REASONS),
  description: z.string().min(10, "Give a few more details"),
});

export interface DisputeState {
  error?: string;
  success?: boolean;
}

export async function raiseDisputeAction(
  _prevState: DisputeState,
  formData: FormData
): Promise<DisputeState> {
  const parsed = disputeSchema.safeParse({
    reference: formData.get("reference"),
    reason: formData.get("reason"),
    description: formData.get("description"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { reference, reason, description } = parsed.data;

  const transaction = await prisma.escrowTransaction.findUnique({
    where: { reference },
    include: { seller: true },
  });
  if (!transaction) return { error: "Order not found" };
  if (!(await isBuyerAuthenticated(reference, transaction))) {
    return { error: "This action is only available from your private order link." };
  }

  const files = formData.getAll("evidence").filter((f): f is File => f instanceof File);
  if (files.length === 0) {
    return { error: "Please attach at least one photo or video as evidence" };
  }
  let evidenceUrls: string[];
  try {
    evidenceUrls = await saveDisputeEvidence(files, reference, transaction.id, "BUYER");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Upload failed" };
  }

  try {
    await prisma.$transaction((tx) =>
      raiseDispute(tx, transaction, { reason, description, evidenceUrls })
    );
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not open dispute" };
  }

  const config = await getPlatformConfig();
  const reasonLabel = DISPUTE_REASON_LABEL[reason];
  const trackingUrl = `${await getAppOrigin()}/dashboard/seller/orders`;
  await Promise.all([
    alertSellerDisputeOpened({
      sellerEmail: transaction.seller.email,
      sellerPhone: transaction.seller.phone,
      reference: transaction.reference,
      itemTitle: transaction.title,
      platformName: config.platformName,
      trackingUrl,
      reasonLabel,
    }),
    alertAdminDisputeOpened({
      supportEmail: config.supportEmail,
      reference: transaction.reference,
      itemTitle: transaction.title,
      platformName: config.platformName,
      trackingUrl: `${await getAppOrigin()}/dashboard/admin`,
      reasonLabel,
    }),
  ]);

  revalidatePath(`/pay/${reference}`);
  revalidatePath("/dashboard/seller/orders");
  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

// ---------------------------------------------------------------------------
// Flow E (continued): shared dispute message thread + mutual settlement
// ---------------------------------------------------------------------------

const disputeMessageSchema = z.object({
  reference: z.string(),
  senderRole: z.enum(["BUYER", "SELLER"]),
  message: z.string().min(1, "Write a message before sending"),
});

export interface DisputeMessageState {
  error?: string;
  success?: boolean;
}

/**
 * Posts a message/counter-evidence photo into the shared dispute thread.
 * Buyer side follows the same reference-only trust model as every other
 * buyer action in this app (no session). Seller side requires the seller's
 * own session and confirms ownership of the order.
 */
export async function postDisputeMessageAction(
  _prevState: DisputeMessageState,
  formData: FormData
): Promise<DisputeMessageState> {
  const parsed = disputeMessageSchema.safeParse({
    reference: formData.get("reference"),
    senderRole: formData.get("senderRole"),
    message: formData.get("message"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { reference, senderRole, message } = parsed.data;

  const transaction = await prisma.escrowTransaction.findUnique({
    where: { reference },
    include: { seller: true, dispute: true },
  });
  if (!transaction) return { error: "Order not found" };
  if (!transaction.dispute) return { error: "This order has no open dispute" };

  let senderName: string;
  if (senderRole === "SELLER") {
    const seller = await getCurrentSeller();
    if (!seller) return { error: "Please sign in as a seller" };
    if (transaction.sellerId !== seller.id) return { error: "Not your order" };
    senderName = seller.businessName || seller.fullName;
  } else {
    if (!(await isBuyerAuthenticated(reference, transaction))) {
      return { error: "This action is only available from your private order link." };
    }
    senderName = transaction.buyerName || "Buyer";
  }

  const file = formData.get("evidence");
  let evidenceUrl: string | null = null;
  if (file instanceof File && file.size > 0) {
    try {
      const [url] = await saveDisputeEvidence([file], reference, transaction.id, senderRole);
      evidenceUrl = url ?? null;
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Upload failed" };
    }
  }

  await prisma.disputeMessage.create({
    data: {
      disputeId: transaction.dispute.id,
      senderRole,
      senderName,
      message,
      evidenceUrl,
    },
  });

  revalidatePath(`/pay/${reference}`);
  revalidatePath("/dashboard/seller/orders");
  return { success: true };
}

/**
 * Buyer-triggered mutual settlement: the two parties reached an agreement
 * directly, so the buyer releases funds themselves — same payout logic and
 * amount a normal buyer confirmation would give, just from DISPUTED instead
 * of DELIVERED_PENDING. Requires the buyer's own order-link token.
 */
export async function buyerMutualReleaseAction(
  _prevState: DisputeState,
  formData: FormData
): Promise<DisputeState> {
  const reference = formData.get("reference");
  if (typeof reference !== "string") return { error: "Invalid submission" };

  const transaction = await prisma.escrowTransaction.findUnique({
    where: { reference },
    include: { seller: true },
  });
  if (!transaction) return { error: "Order not found" };
  if (!(await isBuyerAuthenticated(reference, transaction))) {
    return { error: "This action is only available from your private order link." };
  }

  try {
    await prisma.$transaction((tx) =>
      resolveDisputeReleaseToSeller(
        tx,
        transaction,
        "Mutual agreement — buyer released funds directly"
      )
    );
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not release funds" };
  }

  const config = await getPlatformConfig();
  const { sellerShare } = splitFee(transaction.escrowFee, transaction.feePayer);
  const payout = transaction.itemAmount.add(transaction.deliveryFee).sub(sellerShare);
  const trackingUrl = `${await getAppOrigin()}/pay/${transaction.reference}`;

  await alertSellerFundsReleased({
    sellerEmail: transaction.seller.email,
    sellerPhone: transaction.seller.phone,
    reference: transaction.reference,
    itemTitle: transaction.title,
    payoutFormatted: formatNaira(payout),
    platformName: config.platformName,
    trackingUrl,
  });

  revalidatePath(`/pay/${reference}`);
  revalidatePath("/dashboard/seller/orders");
  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

/**
 * Seller-triggered mutual settlement: the two parties reached an agreement
 * directly, so the seller refunds the buyer themselves — full refund, seller
 * gets nothing, routed to the buyer's verified checkout bank account if
 * Paystack's automatic card refund fails. Requires the seller's own session.
 */
export async function sellerMutualRefundAction(
  _prevState: DisputeState,
  formData: FormData
): Promise<DisputeState> {
  const seller = await getCurrentSeller();
  if (!seller) return { error: "Please sign in as a seller" };

  const reference = formData.get("reference");
  if (typeof reference !== "string") return { error: "Invalid submission" };

  const transaction = await prisma.escrowTransaction.findUnique({
    where: { reference },
  });
  if (!transaction) return { error: "Order not found" };
  if (transaction.sellerId !== seller.id) return { error: "Not your order" };

  try {
    await prisma.$transaction(async (tx) => {
      await resolveDisputeForBuyer(
        tx,
        transaction,
        "Mutual agreement — seller refunded buyer directly"
      );
      await markRefundPending(tx, transaction.id, transaction.totalPaid);
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not refund buyer" };
  }

  // Only call Paystack once the status change has committed — if the refund
  // call fails or the process dies in between, the order is already REFUNDED
  // and queueManualRefund below is a safe, idempotent fallback, never a
  // double-refund risk.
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
    console.error("[sellerMutualRefundAction] Paystack refund failed", message);
    if (isDuplicateRefundReference(message)) {
      await resolveUnclearRefund(transaction.id, refundRef, transaction.totalPaid, message);
    } else {
      await prisma.$transaction((tx) =>
        queueManualRefund(tx, transaction.id, transaction.totalPaid, message)
      );
    }
  }

  revalidatePath(`/pay/${reference}`);
  revalidatePath("/dashboard/seller/orders");
  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}

// ---------------------------------------------------------------------------
// Seller payouts: bank details + withdraw (Phase 4 — seller dashboard)
// ---------------------------------------------------------------------------

const bankDetailsSchema = z.object({
  bankCode: z.string().min(1, "Select a bank"),
  accountNumber: z.string().regex(/^\d{10}$/, "Enter a valid 10-digit account number"),
});

export interface BankDetailsState {
  error?: string;
  success?: boolean;
}

export async function setupSellerBankAction(
  _prevState: BankDetailsState,
  formData: FormData
): Promise<BankDetailsState> {
  const seller = await getCurrentSeller();
  if (!seller) return { error: "Please sign in as a seller" };

  const parsed = bankDetailsSchema.safeParse({
    bankCode: formData.get("bankCode"),
    accountNumber: formData.get("accountNumber"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const { bankCode, accountNumber } = parsed.data;
  const config = await getPlatformConfig();

  try {
    let accountName: string;
    try {
      const resolved = await resolveAccountNumber(accountNumber, bankCode);
      accountName = resolved.account_name;
    } catch (err) {
      // When verification is required (the default), a resolution failure
      // blocks setup. When the admin has turned it off, fall back to an
      // unverified record rather than refusing to save the seller's bank.
      if (config.requireBankVerification) throw err;
      accountName = "Unverified account";
    }

    const recipient = await createTransferRecipient({
      name: accountName,
      accountNumber,
      bankCode,
    });

    await prisma.user.update({
      where: { id: seller.id },
      data: {
        bankCode,
        accountNumber,
        accountName,
        paystackRecipientCode: recipient.recipient_code,
      },
    });
  } catch (err) {
    console.error("[setupSellerBankAction] Paystack error", err);
    return {
      error:
        err instanceof Error
          ? err.message
          : "Could not verify that account. Check the details and try again.",
    };
  }

  revalidatePath("/dashboard/seller");
  return { success: true };
}

export interface WithdrawState {
  error?: string;
  success?: boolean;
  queued?: boolean; // true when Paystack couldn't pay instantly and it's now a PENDING_MANUAL payout request
}

export interface WithdrawOtpState {
  error?: string;
  otpRequested?: boolean;
  // Only set outside production, and only when neither Resend nor Termii is
  // configured to actually deliver the code — lets local/test flows complete
  // without real API keys, without ever risking this in a live deployment.
  testOtp?: string;
  // Set whenever a configured provider actually attempted delivery and
  // failed (e.g. Resend's domain-not-verified rejection) — shown even in
  // production, so a failed send is never mistaken for a silent success.
  deliveryError?: string;
}

/** Shared eligibility checks, run both before sending the withdrawal OTP and
 *  again (on fresh data) once it's confirmed, since balance/config may have
 *  changed in between. */
async function checkWithdrawalEligibility(
  seller: User
): Promise<{ error: string } | { minWithdrawal: number }> {
  if (seller.isSuspended) {
    return { error: seller.suspendedReason ?? "Your account has been suspended. Contact support." };
  }

  const config = await getPlatformConfig();
  if (!config.payoutsEnabled) {
    return { error: "Withdrawals are temporarily disabled. Please try again later." };
  }
  if (!seller.paystackRecipientCode) {
    return { error: "Add your bank details before withdrawing" };
  }
  if (seller.walletBalance.lessThanOrEqualTo(0)) {
    return { error: "No funds available to withdraw" };
  }

  const minWithdrawal = koboToNaira(config.minWithdrawalKobo);
  if (seller.walletBalance.lessThan(minWithdrawal)) {
    return { error: `Minimum withdrawal is ${formatNaira(minWithdrawal)}` };
  }

  return { minWithdrawal };
}

/** Step 1: send a 6-digit OTP to the seller's own email/phone before any withdrawal is processed. */
export async function requestWithdrawalOtpAction(
  _prevState: WithdrawOtpState,
  _formData: FormData
): Promise<WithdrawOtpState> {
  const seller = await getCurrentSeller();
  if (!seller) return { error: "Please sign in as a seller" };

  const eligibility = await checkWithdrawalEligibility(seller);
  if ("error" in eligibility) return { error: eligibility.error };

  const config = await getPlatformConfig();
  const otp = generateWithdrawalOtp();
  const otpHash = await hashPassword(otp);
  const withdrawalOtpExpiresAt = new Date(
    Date.now() + config.withdrawalOtpExpiryMinutes * 60 * 1000
  );

  await prisma.user.update({
    where: { id: seller.id },
    data: { withdrawalOtpHash: otpHash, withdrawalOtpExpiresAt, withdrawalOtpAttempts: 0 },
  });

  const { delivered, error } = await sendWithdrawalOtp({
    email: seller.email,
    phone: seller.phone,
    otp,
    platformName: config.platformName,
    expiryMinutes: config.withdrawalOtpExpiryMinutes,
  });

  return {
    otpRequested: true,
    testOtp: !delivered && !error && process.env.NODE_ENV !== "production" ? otp : undefined,
    deliveryError: error,
  };
}

/** The actual payout, run only once the withdrawal OTP has been verified.
 *  Debits the wallet first (atomically guarded on sufficient balance), then
 *  calls Paystack — reversing the debit with a ledger CREDIT entry if the
 *  transfer genuinely fails, so money is never gone without a trace. */
/**
 * Resolves an uncertain transfer outcome by asking Paystack directly, never
 * guessing from the shape of our own request. Reverses the debit only on a
 * confirmed failure; on anything still ambiguous after asking, the debit is
 * left exactly as it is and the already-existing PayoutRequest tracking row
 * (created by processWithdrawal before Paystack was ever called) is updated
 * in place for manual review — never a second row, never a duplicate.
 */
async function resolveUncertainTransfer(
  seller: User,
  reference: string,
  amount: Prisma.Decimal,
  context: string
): Promise<WithdrawState> {
  let verified: Awaited<ReturnType<typeof verifyTransferStatus>> | null = null;
  try {
    verified = await verifyTransferStatus(reference);
  } catch (verifyErr) {
    console.error(`[processWithdrawal] Could not verify transfer status for ${reference}`, verifyErr);
  }

  if (verified?.status === "success") {
    // It went through after all — keep the debit, nothing to reverse.
    await prisma.payoutRequest.update({
      where: { reference },
      data: { status: "PAID", paidAt: new Date(), reason: "Paystack transfer confirmed via verify" },
    });
    revalidatePath("/dashboard/seller");
    return { success: true };
  }

  if (verified?.status === "failed" || verified?.status === "reversed") {
    // Confirmed by Paystack, not just inferred from our own error — safe to
    // reverse the debit with a CREDIT ledger entry, and nothing is owed so
    // the tracking row is removed rather than left to be mistaken for a
    // pending payout.
    await prisma.$transaction(async (tx) => {
      const reversed = await tx.user.update({
        where: { id: seller.id },
        data: { walletBalance: { increment: amount } },
      });
      await tx.ledgerEntry.create({
        data: {
          userId: seller.id,
          type: "CREDIT",
          amount,
          balanceAfter: reversed.walletBalance,
          description: `Withdrawal reversal — Paystack transfer failed (${reference}): ${context}`,
        },
      });
      await tx.payoutRequest.delete({ where: { reference } });
    });
    return { error: context };
  }

  // Genuinely unknown: the verify call itself failed, or Paystack still
  // reports the transfer as pending. Guessing either way is the unsafe move
  // (reverse a transfer that later succeeds -> duplicate payout; treat it as
  // settled when it never happened -> seller never gets paid with no record
  // of it). Leave the debit and the tracking row exactly as they are, with
  // the reason updated so a human can resolve it against Paystack's own
  // dashboard.
  try {
    await prisma.payoutRequest.update({
      where: { reference },
      data: {
        reason: `Unconfirmed transfer outcome — verify against Paystack before paying again: ${context}`,
      },
    });
  } catch (queueErr) {
    console.error(
      `[processWithdrawal] Could not update unconfirmed-transfer review for ${reference}`,
      queueErr
    );
  }
  revalidatePath("/dashboard/seller");
  return { success: true, queued: true };
}

async function processWithdrawal(seller: User): Promise<WithdrawState> {
  const config = await getPlatformConfig();
  const amount = seller.walletBalance;
  const reference = `WD-${generateReference().slice(4)}`; // reuse the TRX-xxxxx-NG shape, prefixed WD

  try {
    await prisma.$transaction(async (tx) => {
      const guard = await tx.user.updateMany({
        where: { id: seller.id, walletBalance: { gte: amount } },
        data: { walletBalance: { decrement: amount } },
      });
      if (guard.count !== 1) {
        throw new Error("INSUFFICIENT_BALANCE");
      }
      const updated = await tx.user.findUniqueOrThrow({ where: { id: seller.id } });
      await tx.ledgerEntry.create({
        data: {
          userId: seller.id,
          type: "DEBIT",
          amount,
          balanceAfter: updated.walletBalance,
          description: `Withdrawal to ${seller.accountName ?? "bank"} (${reference})`,
        },
      });
      // Created in the SAME transaction as the debit, so a crash right
      // after this commits still leaves a trace that a withdrawal was in
      // flight — instead of looking identical to a quiet legitimate
      // success. PENDING_MANUAL here starts as a transient "awaiting
      // Paystack outcome" marker; every branch below either upgrades it to
      // PAID, deletes it on a confirmed reversal, or leaves it as the
      // genuine manual-review queue entry admins already see today.
      await tx.payoutRequest.create({
        data: {
          sellerId: seller.id,
          amount,
          reference,
          reason: "Awaiting Paystack transfer outcome",
        },
      });
    });
  } catch (err) {
    if (err instanceof Error && err.message === "INSUFFICIENT_BALANCE") {
      return { error: "No funds available to withdraw" };
    }
    console.error(`[processWithdrawal] Debit failed for ${reference}`, err);
    return { error: "Could not process withdrawal, please try again" };
  }

  let starterBusinessReason: string | null = null;
  try {
    const result = await initiateTransfer({
      amountKobo: nairaToKobo(amount),
      recipientCode: seller.paystackRecipientCode!,
      reference,
      reason: `${config.platformName} seller payout`,
    });
    if (result.status === "success") {
      await prisma.payoutRequest.update({
        where: { reference },
        data: { status: "PAID", paidAt: new Date(), reason: "Paystack transfer confirmed automatically" },
      });
      revalidatePath("/dashboard/seller");
      return { success: true };
    }
    // Paystack accepted the request but hasn't confirmed settlement yet
    // (e.g. "pending"/"otp") — resolve it the same careful way as a thrown
    // error below, instead of assuming success just because nothing threw.
    return await resolveUncertainTransfer(seller, reference, amount, `Transfer status: ${result.status}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Transfer failed, please try again";
    const matchedStarterBusiness = STARTER_BUSINESS_REJECTION.test(message);
    console.error(
      `[processWithdrawal] Paystack transfer failed for ${reference}: "${message}" (starter-business match: ${matchedStarterBusiness})`
    );
    if (!matchedStarterBusiness) {
      // The error above tells us our request to Paystack didn't come back
      // clean — it does NOT tell us whether Paystack ever actually moved the
      // money. A network timeout or a 5xx can happen *after* Paystack has
      // already initiated the transfer; reversing the debit on that
      // assumption would hand the seller a free duplicate payout the moment
      // the transfer actually clears. Ask Paystack directly before touching
      // the wallet either way.
      return await resolveUncertainTransfer(seller, reference, amount, message);
    }
    // Starter Business accounts can't send third-party payouts automatically —
    // queue it for an admin to pay out-of-band instead of failing outright.
    // The debit above stays in place; it's genuinely owed, just not yet paid.
    starterBusinessReason = message;
  }

  if (starterBusinessReason) {
    try {
      await prisma.payoutRequest.update({
        where: { reference },
        data: { reason: starterBusinessReason },
      });
    } catch (err) {
      console.error(`[processWithdrawal] Could not queue manual payout for ${reference}`, err);
      return { error: "Could not queue the withdrawal request, please try again" };
    }
  }

  revalidatePath("/dashboard/seller");
  return starterBusinessReason ? { success: true, queued: true } : { success: true };
}

const withdrawOtpSchema = z.object({
  otp: z.string().regex(/^\d{6}$/, "Enter the 6-digit code"),
});

/** Step 2: verify the OTP, then run the actual withdrawal. */
export async function confirmWithdrawalOtpAction(
  _prevState: WithdrawState,
  formData: FormData
): Promise<WithdrawState> {
  const seller = await getCurrentSeller();
  if (!seller) return { error: "Please sign in as a seller" };

  const parsed = withdrawOtpSchema.safeParse({ otp: formData.get("otp") });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid code" };
  }

  if (!seller.withdrawalOtpHash || !seller.withdrawalOtpExpiresAt) {
    return { error: "Request a new withdrawal code first" };
  }
  if (seller.withdrawalOtpAttempts >= MAX_OTP_ATTEMPTS) {
    return { error: "Too many wrong attempts — request a new withdrawal code" };
  }
  if (new Date() >= seller.withdrawalOtpExpiresAt) {
    await prisma.user.update({
      where: { id: seller.id },
      data: { withdrawalOtpHash: null, withdrawalOtpExpiresAt: null, withdrawalOtpAttempts: 0 },
    });
    return { error: "That code has expired — request a new one" };
  }

  const capturedHash = seller.withdrawalOtpHash;
  const valid = await verifyPassword(parsed.data.otp, capturedHash);
  if (!valid) {
    // Atomic DB-level increment, not a read-modify-write of a stale snapshot
    // — Postgres's row lock serializes concurrent guesses so they genuinely
    // accumulate instead of parallel requests each computing "attempts + 1"
    // off the same number and collapsing several wrong tries into one.
    const incremented = await prisma.user.updateMany({
      where: { id: seller.id, withdrawalOtpHash: capturedHash },
      data: { withdrawalOtpAttempts: { increment: 1 } },
    });
    let voided = false;
    if (incremented.count === 1) {
      const after = await prisma.user.findUniqueOrThrow({ where: { id: seller.id } });
      voided = after.withdrawalOtpAttempts >= MAX_OTP_ATTEMPTS;
      if (voided) {
        await prisma.user.updateMany({
          where: { id: seller.id, withdrawalOtpHash: capturedHash },
          data: { withdrawalOtpHash: null, withdrawalOtpExpiresAt: null },
        });
      }
    }
    return {
      error: voided
        ? "Incorrect code. Too many wrong attempts — request a new withdrawal code."
        : "Incorrect code",
    };
  }

  // One-time use: consume atomically, conditioned on the exact hash we just
  // verified, so two concurrent requests holding the same valid OTP can't
  // both pass this check before either clears it (the double-payout TOCTOU
  // the plain unconditional update above used to allow).
  const consumed = await prisma.user.updateMany({
    where: { id: seller.id, withdrawalOtpHash: capturedHash },
    data: { withdrawalOtpHash: null, withdrawalOtpExpiresAt: null, withdrawalOtpAttempts: 0 },
  });
  if (consumed.count !== 1) {
    return { error: "This code has already been used — request a new one" };
  }

  const fresh = await prisma.user.findUniqueOrThrow({ where: { id: seller.id } });
  const eligibility = await checkWithdrawalEligibility(fresh);
  if ("error" in eligibility) return { error: eligibility.error };

  return processWithdrawal(fresh);
}
