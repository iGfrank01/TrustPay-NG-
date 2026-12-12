// No dependency on @prisma/client's Decimal (or on Node built-ins like
// crypto — see reference.ts for that) here: this file is imported from a
// client component (CreateLinkForm, for the live fee preview), and either
// pulls in things that can't bundle for the browser. Fees are at most 2
// decimal places, so plain-number math with explicit rounding is precise
// enough and keeps this file isomorphic.

type NumberLike = number | string | { toString(): string };
type FeePayer = "SELLER" | "BUYER" | "SPLIT";

function toNumber(value: NumberLike): number {
  return typeof value === "number" ? value : Number(value.toString());
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Platform revenue rate, within the spec's 1.5%–2.5% range. */
export const ESCROW_FEE_RATE = 0.02;

export interface FeeBreakdown {
  escrowFee: number;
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

/**
 * Computes the escrow fee from itemAmount, splits it per feePayer, then
 * derives totalPaid (buyer's checkout charge) and sellerPayout (Flow D).
 * Used once, at link creation (Flow A) — release-time payout should instead
 * use splitFee() against the already-stored escrowFee, so a later change to
 * ESCROW_FEE_RATE can't retroactively change an existing order's numbers.
 */
export function calculateFees(
  itemAmount: NumberLike,
  deliveryFee: NumberLike,
  feePayer: FeePayer
): FeeBreakdown {
  const item = toNumber(itemAmount);
  const delivery = toNumber(deliveryFee);
  const escrowFee = round2(item * ESCROW_FEE_RATE);
  const { buyerShare, sellerShare } = splitFee(escrowFee, feePayer);

  return {
    escrowFee,
    buyerShare,
    sellerShare,
    totalPaid: round2(item + delivery + buyerShare),
    sellerPayout: round2(item + delivery - sellerShare),
  };
}
