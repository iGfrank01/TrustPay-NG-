import type { EscrowStatus } from "@prisma/client";

export const STATUS_LABEL: Record<EscrowStatus, string> = {
  PENDING_PAYMENT: "Awaiting Payment",
  FUNDED: "Funded — Ship Now",
  DISPATCHED: "Dispatched",
  DELIVERED_PENDING: "Delivered — Inspection Window",
  COMPLETED: "Completed",
  DISPUTED: "Disputed",
  REFUNDED: "Refunded",
  CANCELLED: "Cancelled",
};

export const STATUS_BADGE_CLASS: Record<EscrowStatus, string> = {
  PENDING_PAYMENT: "bg-slate-100 text-slate-600 ring-slate-500/20",
  FUNDED: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  DISPATCHED: "bg-sky-50 text-sky-700 ring-sky-600/20",
  DELIVERED_PENDING: "bg-amber-50 text-amber-700 ring-amber-600/20",
  COMPLETED: "bg-emerald-600 text-white ring-emerald-700/20",
  DISPUTED: "bg-rose-50 text-rose-700 ring-rose-600/20",
  REFUNDED: "bg-slate-200 text-slate-700 ring-slate-500/20",
  CANCELLED: "bg-slate-100 text-slate-400 ring-slate-400/20",
};

export const ESCROW_STEPS: EscrowStatus[] = [
  "PENDING_PAYMENT",
  "FUNDED",
  "DISPATCHED",
  "DELIVERED_PENDING",
  "COMPLETED",
];

export const DISPUTE_REASONS = [
  "DAMAGED",
  "WRONG_ITEM",
  "NEVER_DELIVERED",
  "INCOMPLETE_ORDER",
  "OTHER",
] as const;

export type DisputeReason = (typeof DISPUTE_REASONS)[number];

export const DISPUTE_REASON_LABEL: Record<DisputeReason, string> = {
  DAMAGED: "Damaged Item",
  WRONG_ITEM: "Wrong Item",
  NEVER_DELIVERED: "Never Delivered",
  INCOMPLETE_ORDER: "Incomplete Order",
  OTHER: "Other",
};
