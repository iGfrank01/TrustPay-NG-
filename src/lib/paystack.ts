import crypto from "crypto";

const PAYSTACK_BASE_URL = "https://api.paystack.co";

function getSecretKey(): string {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) throw new Error("PAYSTACK_SECRET_KEY is not set");
  return key;
}

async function paystackRequest<T>(
  path: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(`${PAYSTACK_BASE_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${getSecretKey()}`,
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });

  const body = await res.json();

  if (!res.ok || body.status === false) {
    throw new Error(body.message ?? `Paystack request failed: ${res.status}`);
  }

  return body.data as T;
}

/**
 * Verifies that a webhook request genuinely came from Paystack.
 * Paystack signs the raw request body with the secret key using HMAC SHA512
 * and sends it in the `x-paystack-signature` header. Must be checked against
 * the *raw* request body — not a re-serialized JSON object — before trusting
 * the payload, since re-serialization can change byte-for-byte content.
 */
export function verifyPaystackSignature(
  rawBody: string,
  signature: string | null
): boolean {
  if (!signature) return false;

  const expected = crypto
    .createHmac("sha512", getSecretKey())
    .update(rawBody)
    .digest("hex");

  const expectedBuf = Buffer.from(expected, "hex");
  // A malformed header (non-hex characters, or hex of the wrong length —
  // trivial for any caller to send) makes Buffer.from(signature, "hex")
  // produce a buffer shorter/longer than expectedBuf. timingSafeEqual
  // throws on a length mismatch rather than returning false, which would
  // otherwise turn "reject this garbage with 401" into an uncaught
  // exception in the webhook route. Check length first — comparing the
  // ATTACKER-SUPPLIED value's length leaks nothing about the secret, so
  // this is not a timing side-channel concern.
  const signatureBuf = Buffer.from(signature, "hex");
  if (signatureBuf.length !== expectedBuf.length) return false;

  return crypto.timingSafeEqual(expectedBuf, signatureBuf);
}

export interface InitializeTransactionParams {
  email: string;
  amountKobo: number;
  reference: string;
  callbackUrl?: string;
  metadata?: Record<string, unknown>;
}

export interface InitializeTransactionResult {
  authorization_url: string;
  access_code: string;
  reference: string;
}

/** Initializes a Paystack transaction (checkout) for a buyer funding an escrow. */
export function initializeTransaction(
  params: InitializeTransactionParams
): Promise<InitializeTransactionResult> {
  return paystackRequest<InitializeTransactionResult>(
    "/transaction/initialize",
    {
      method: "POST",
      body: JSON.stringify({
        email: params.email,
        amount: params.amountKobo,
        reference: params.reference,
        callback_url: params.callbackUrl,
        metadata: params.metadata,
      }),
    }
  );
}

export interface VerifyTransactionResult {
  status: "success" | "failed" | "abandoned";
  reference: string;
  amount: number; // kobo
  currency: string;
  paid_at: string | null;
  customer: { email: string };
}

/** Independently confirms a transaction's status with Paystack — used alongside
 *  (never instead of) webhook signature verification, since webhooks can be replayed
 *  or spoofed if the signature check is skipped. */
export function verifyTransaction(
  reference: string
): Promise<VerifyTransactionResult> {
  return paystackRequest<VerifyTransactionResult>(
    `/transaction/verify/${encodeURIComponent(reference)}`
  );
}

export interface CreateTransferRecipientParams {
  name: string;
  accountNumber: string;
  bankCode: string;
}

export interface TransferRecipientResult {
  recipient_code: string;
  active: boolean;
}

/** Creates (or re-creates) a Paystack transfer recipient for seller payouts. */
export function createTransferRecipient(
  params: CreateTransferRecipientParams
): Promise<TransferRecipientResult> {
  return paystackRequest<TransferRecipientResult>("/transferrecipient", {
    method: "POST",
    body: JSON.stringify({
      type: "nuban",
      name: params.name,
      account_number: params.accountNumber,
      bank_code: params.bankCode,
      currency: "NGN",
    }),
  });
}

export interface InitiateTransferParams {
  amountKobo: number;
  recipientCode: string;
  reference: string;
  reason?: string;
}

export interface TransferResult {
  transfer_code: string;
  reference: string;
  status: string;
}

/** Pays out from the platform's Paystack balance to a seller's bank account. */
export function initiateTransfer(
  params: InitiateTransferParams
): Promise<TransferResult> {
  return paystackRequest<TransferResult>("/transfer", {
    method: "POST",
    body: JSON.stringify({
      source: "balance",
      amount: params.amountKobo,
      recipient: params.recipientCode,
      reference: params.reference,
      reason: params.reason,
    }),
  });
}

// Paystack's exact wording for a Starter Business account rejecting a
// third-party payout is:
//   "You cannot initiate third party payouts as a starter business"
// Match that literal phrase first (case-insensitive), with looser variants
// as a fallback since Paystack doesn't document a stable error code here.
// This rejection happens synchronously inside initiateTransfer — Paystack
// never creates a transfer object for the reference, so verifyTransferStatus
// has nothing to ever find for these; reconciliation must skip them, not
// poll them.
export const STARTER_BUSINESS_REJECTION =
  /you cannot initiate third party payouts as a starter business|starter business|starter plan|third[- ]?part(?:y|ies)/i;

export interface TransferVerifyResult {
  status: "success" | "failed" | "pending" | "reversed" | "otp" | string;
  reference: string;
  amount: number; // kobo
}

/**
 * Independently confirms a transfer's true outcome with Paystack — used
 * whenever initiateTransfer itself threw (network error, timeout, 5xx),
 * since that tells us our request didn't come back clean, not whether
 * Paystack ever actually moved the money. Never infer success/failure from
 * the shape of our own error alone once a transfer may have been initiated.
 */
export function verifyTransferStatus(reference: string): Promise<TransferVerifyResult> {
  return paystackRequest<TransferVerifyResult>(
    `/transfer/verify/${encodeURIComponent(reference)}`
  );
}

export interface ResolveAccountResult {
  account_number: string;
  account_name: string;
}

/** Paystack's documented test-mode-only bank code — never a real bank, and
 *  only recognized by Paystack itself in sk_test_ mode. */
export const TEST_BANK_CODE = "001";

export function isPaystackTestMode(): boolean {
  return Boolean(process.env.PAYSTACK_SECRET_KEY?.startsWith("sk_test_"));
}

/** Resolves a bank account number to an account name, for KYC / payout setup. */
export function resolveAccountNumber(
  accountNumber: string,
  bankCode: string
): Promise<ResolveAccountResult> {
  // Paystack caps live bank-resolve lookups at 3/day even in test mode. The
  // "001" test bank code lets local/staging checkout testing continue
  // without hitting that cap — this branch is unreachable once
  // PAYSTACK_SECRET_KEY is switched to sk_live_.
  if (bankCode === TEST_BANK_CODE && isPaystackTestMode()) {
    return Promise.resolve({
      account_number: accountNumber,
      account_name: "Paystack Test Bank Account",
    });
  }
  return paystackRequest<ResolveAccountResult>(
    `/bank/resolve?account_number=${encodeURIComponent(
      accountNumber
    )}&bank_code=${encodeURIComponent(bankCode)}`
  );
}

export interface BankListItem {
  name: string;
  code: string;
}

/** Lists Nigerian banks for the seller's bank-details form. */
export async function listBanks(): Promise<BankListItem[]> {
  const banks = await paystackRequest<BankListItem[]>("/bank?country=nigeria&currency=NGN");
  if (isPaystackTestMode()) {
    return [{ code: TEST_BANK_CODE, name: "Paystack Test Bank (001)" }, ...banks];
  }
  return banks;
}

export interface RefundResult {
  status: string;
  amount: number; // kobo
  reference: string;
}

/**
 * Refunds a buyer's original charge (Flow E dispute resolution). Pass
 * amountKobo for a partial refund (e.g. item price only, PoD protection);
 * omit it for a full refund of the original charge. refundReference must be
 * a deterministic, caller-derived string (see refundReferenceFor in
 * @/lib/refund) — Paystack enforces it as unique, so a retried call against
 * a refund that already exists fails with a duplicate-reference error
 * instead of silently creating a second refund, and that same reference can
 * look the real outcome up afterward via findRefundByReference.
 */
export function refundTransaction(
  transactionReference: string,
  refundReference: string,
  amountKobo?: number
): Promise<RefundResult> {
  return paystackRequest<RefundResult>("/refund", {
    method: "POST",
    body: JSON.stringify({
      transaction: transactionReference,
      reference: refundReference,
      ...(amountKobo !== undefined ? { amount: amountKobo } : {}),
    }),
  });
}

export interface RefundRecord {
  reference: string;
  status: "pending" | "processing" | "processed" | "failed" | string;
  amount: number; // kobo
}

/**
 * Looks up a refund by OUR reference via Paystack's documented List Refunds
 * endpoint filtered by `reference` (Paystack has no dedicated single-refund
 * GET by our own reference, only this list-filtered-to-one-row form —
 * https://paystack.com/docs/payments/refunds/). Used by reconciliation to
 * resolve a refund left REFUND_PENDING/REFUND_SUBMITTED, never to guess at
 * an outcome locally.
 */
export async function findRefundByReference(reference: string): Promise<RefundRecord | null> {
  const result = await paystackRequest<RefundRecord[]>(
    `/refund?reference=${encodeURIComponent(reference)}`
  );
  return result[0] ?? null;
}
