"use client";

import { useActionState, useState } from "react";
import type { EscrowStatus } from "@prisma/client";
import { SlidersHorizontal } from "lucide-react";
import {
  forceReleaseAction,
  forceRefundAction,
  markRefundPaidAction,
  type OverrideState,
  type MarkRefundPaidState,
} from "@/app/actions/admin";
import { SubmitButton } from "@/components/SubmitButton";
import { StatusBadge } from "@/components/StatusBadge";
import { formatNaira } from "@/lib/money";

export interface TransactionView {
  id: string;
  reference: string;
  title: string;
  status: EscrowStatus;
  itemAmount: string;
  deliveryFee: string;
  escrowFee: string;
  totalPaid: string;
  feePercentApplied: number;
  sellerName: string;
  buyerName: string | null;
  hasDispute: boolean;
  createdAt: string;
  buyerBankName: string | null;
  buyerAccountNumber: string | null;
  buyerAccountName: string | null;
  refundStatus: string | null;
  refundAmount: string | null;
}

const NON_TERMINAL: EscrowStatus[] = [
  "FUNDED",
  "DISPATCHED",
  "DELIVERED_PENDING",
  "DISPUTED",
];

// Every non-terminal refund state still needs an admin's eyes — not just the
// original "Paystack rejected it outright" (PENDING_MANUAL) case.
const REFUND_NEEDS_ATTENTION = ["PENDING_MANUAL", "REFUND_PENDING", "REFUND_SUBMITTED"];
const REFUND_RESOLVED_MESSAGE: Record<string, string> = {
  PENDING_MANUAL: "Paystack's automatic refund failed. Settle to the buyer's bank above, then mark it paid.",
  REFUND_PENDING: "Refund decided but not yet confirmed by Paystack. Verify against Paystack before marking paid.",
  REFUND_SUBMITTED: "Refund submitted to Paystack but not yet confirmed. Verify against Paystack before marking paid.",
};

const initial: OverrideState = {};
const initialRefundPaid: MarkRefundPaidState = {};

export function TransactionRow({ order }: { order: TransactionView }) {
  const [open, setOpen] = useState(false);
  const [releaseState, releaseAction] = useActionState(forceReleaseAction, initial);
  const [refundState, refundAction] = useActionState(forceRefundAction, initial);
  const [refundPaidState, refundPaidAction] = useActionState(
    markRefundPaidAction,
    initialRefundPaid
  );

  const overridable = NON_TERMINAL.includes(order.status);
  const refundPaid =
    refundPaidState.success ||
    order.refundStatus === "PAID" ||
    order.refundStatus === "REFUND_SUCCESS";
  const refundPending =
    !refundPaid && REFUND_NEEDS_ATTENTION.includes(order.refundStatus ?? "");

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">
            {order.title}
          </p>
          <p className="truncate text-xs text-slate-500">
            <span className="font-mono">{order.reference}</span> · {order.sellerName}
            {" → "}
            {order.buyerName ?? "no buyer yet"}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Fee {order.feePercentApplied}% ·{" "}
            {new Date(order.createdAt).toLocaleDateString("en-NG")}
          </p>
          {order.buyerAccountNumber && (
            <p className="mt-1 text-xs text-slate-400">
              Refund bank: {order.buyerBankName} · {order.buyerAccountNumber} ·{" "}
              {order.buyerAccountName}
            </p>
          )}
        </div>
        <div className="shrink-0 text-right">
          <StatusBadge status={order.status} />
          <p className="mt-1.5 text-sm font-bold text-slate-900">
            {formatNaira(order.totalPaid)}
          </p>
          {refundPaid && order.refundStatus && (
            <p className="mt-1 text-xs font-medium text-emerald-600">Refund paid</p>
          )}
        </div>
      </div>

      {refundPending && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 ring-1 ring-inset ring-amber-200">
          <p className="text-xs text-amber-800">
            Pending manual refund of {formatNaira(order.refundAmount ?? order.totalPaid)} —{" "}
            {order.refundStatus && REFUND_RESOLVED_MESSAGE[order.refundStatus]
              ? REFUND_RESOLVED_MESSAGE[order.refundStatus]
              : "Settle to the buyer's bank above, then mark it paid."}
          </p>
          <form action={refundPaidAction}>
            <input type="hidden" name="reference" value={order.reference} />
            <SubmitButton
              pendingText="Marking…"
              className="bg-amber-600 text-xs text-white hover:bg-amber-700"
            >
              Mark Refund Paid
            </SubmitButton>
          </form>
          {refundPaidState.error && (
            <p className="w-full text-xs text-rose-600">{refundPaidState.error}</p>
          )}
        </div>
      )}

      {overridable && (
        <div className="mt-3 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-700"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {open ? "Hide admin overrides" : "Admin overrides"}
          </button>
        </div>
      )}

      {open && overridable && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <form
            action={releaseAction}
            className="space-y-2 rounded-xl bg-emerald-50/60 p-3 ring-1 ring-emerald-100"
          >
            <input type="hidden" name="reference" value={order.reference} />
            <input
              name="adminNotes"
              placeholder="Reason for forcing release"
              required
              className="w-full rounded-lg border border-emerald-200 bg-white px-2 py-1.5 text-xs"
            />
            <SubmitButton
              pendingText="Releasing…"
              className="bg-emerald-600 text-xs text-white hover:bg-emerald-700"
            >
              Force Release
            </SubmitButton>
            {releaseState.error && (
              <p className="text-xs text-rose-600">{releaseState.error}</p>
            )}
            {releaseState.pendingApproval && (
              <p className="text-xs font-medium text-amber-700">
                Above the dual-approval threshold — queued for a second admin to approve in
                Pending Approvals.
              </p>
            )}
          </form>

          <form
            action={refundAction}
            className="space-y-2 rounded-xl bg-rose-50/60 p-3 ring-1 ring-rose-100"
          >
            <input type="hidden" name="reference" value={order.reference} />
            <input
              name="adminNotes"
              placeholder="Reason for forcing refund"
              required
              className="w-full rounded-lg border border-rose-200 bg-white px-2 py-1.5 text-xs"
            />
            <SubmitButton
              pendingText="Refunding…"
              className="bg-rose-600 text-xs text-white hover:bg-rose-700"
            >
              Force Refund
            </SubmitButton>
            {refundState.error && (
              <p className="text-xs text-rose-600">{refundState.error}</p>
            )}
            {refundState.pendingApproval && (
              <p className="text-xs font-medium text-amber-700">
                Above the dual-approval threshold — queued for a second admin to approve in
                Pending Approvals.
              </p>
            )}
          </form>
        </div>
      )}
    </div>
  );
}
