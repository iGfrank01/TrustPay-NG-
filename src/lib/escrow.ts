// Deliberately has no dependency on @prisma/client's Decimal (or on Node
// built-ins like crypto — see reference.ts for that) here: this file is
// imported from client components (CreateLinkForm, FeeCalculator, for the
// live fee preview), and either pulls in things that can't bundle for the
// browser. Fees are at most 2 decimal places, so plain-number math with
// explicit rounding is precise enough and keeps this file isomorphic.
//
// No fee % or cap is hardcoded here — every caller (server action or client
// preview) supplies a FeeConfig read from PlatformConfig (src/lib/config.ts),
// so the admin-configurable rate is the only source of truth.

type NumberLike = number | string | { toString(): string };
type FeePayer = "SELLER" | "BUYER" | "SPLIT";

function toNumber(value: NumberLike): number {
  return typeof value === "number" ? value : Number(value.toString());
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** The escrow-fee rate (and caps) to apply, sourced from PlatformConfig —
 *  and, for a given seller, their own customFeePercent override if set. */
export interface FeeConfig {
  feePercent: number; // e.g. 2.0 meaning 2%
  minFeeKobo: number;
  maxFeeKobo: number;
}

export interface FeeBreakdown {
  escrowFee: number;
  feePercentApplied: number; // snapshot onto EscrowTransaction.feePercentApplied at creation time
  buyerShare: number;
  sellerShare: number;
  totalPaid: number; // what the buyer is charged at checkout
  sellerPayout: number; // what lands in the seller's wallet on release
}

/** Splits a given escrow fee between buyer and seller per Flow A's feePayer choice. */
export function splitFee(
  escrowFee: NumberLike,
  feePayer: FeePayer
): { buyerShare: number; sellerShare: number } {
  const fee = toNumber(escrowFee);

  const sellerShare =
    feePayer === "SELLER" ? fee : feePayer === "SPLIT" ? round2(fee / 2) : 0;

  return { buyerShare: round2(fee - sellerShare), sellerShare };
}

/** Selectable deposit percentages for Commitment Deposit mode (the default comes from PlatformConfig.defaultDepositPercent). */
export const DEPOSIT_PERCENT_OPTIONS = [10, 20, 30, 50] as const;

/** The per-seller order ceiling, from their KYC tier and PlatformConfig's 3 tier caps. */
export interface TierCapsConfig {
  tier1MaxOrderNaira: number;
  tier2MaxOrderNaira: number;
  maxOrderAmountNaira: number; // Tier 3 cap
}

export function getSellerOrderCap(kycTier: number, caps: TierCapsConfig): number {
  if (kycTier >= 3) return caps.maxOrderAmountNaira;
  if (kycTier === 2) return caps.tier2MaxOrderNaira;
  return caps.tier1MaxOrderNaira;
}

/**
 * Computes the escrow fee from itemAmount (rate and min/max caps from
 * `feeConfig`), splits it per feePayer, then derives totalPaid (buyer's
 * checkout charge) and sellerPayout (Flow D). Used once, at link creation
 * (Flow A) — release-time payout should instead use splitFee() against the
 * already-stored escrowFee, so a later change to PlatformConfig can't
 * retroactively change an existing order's numbers.
 */
export function calculateFees(
  itemAmount: NumberLike,
  deliveryFee: NumberLike,
  feePayer: FeePayer,
  feeConfig: FeeConfig
): FeeBreakdown {
  const item = toNumber(itemAmount);
  const delivery = toNumber(deliveryFee);
  const minFeeNaira = feeConfig.minFeeKobo / 100;
  const maxFeeNaira = feeConfig.maxFeeKobo / 100;
  const escrowFee = clamp(
    round2(item * (feeConfig.feePercent / 100)),
    minFeeNaira,
    maxFeeNaira
  );
  const { buyerShare, sellerShare } = splitFee(escrowFee, feePayer);

  return {
    escrowFee,
    feePercentApplied: feeConfig.feePercent,
    buyerShare,
    sellerShare,
    totalPaid: round2(item + delivery + buyerShare),
    sellerPayout: round2(item + delivery - sellerShare),
  };
}
