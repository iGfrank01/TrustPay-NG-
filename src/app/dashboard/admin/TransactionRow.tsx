"use client";

import { useActionState, useState } from "react";
import type { EscrowStatus } from "@prisma/client";
import { SlidersHorizontal } from "lucide-react";
import {
  forceReleaseAction,
  forceRefundAction,
  type OverrideState,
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
}

const NON_TERMINAL: EscrowStatus[] = [
  "FUNDED",
  "DISPATCHED",
  "DELIVERED_PENDING",
  "DISPUTED",
];

const initial: OverrideState = {};

export function TransactionRow({ order }: { order: TransactionView }) {
  const [open, setOpen] = useState(false);
  const [releaseState, releaseAction] = useActionState(forceReleaseAction, initial);
  const [refundState, refundAction] = useActionState(forceRefundAction, initial);

  const overridable = NON_TERMINAL.includes(order.status);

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
        </div>
        <div className="shrink-0 text-right">
          <StatusBadge status={order.status} />
          <p className="mt-1.5 text-sm font-bold text-slate-900">
            {formatNaira(order.totalPaid)}
          </p>
        </div>
      </div>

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
          </form>
        </div>
      )}
    </div>
  );
}
