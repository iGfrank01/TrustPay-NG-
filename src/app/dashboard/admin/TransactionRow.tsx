"use client";

import { useActionState, useState } from "react";
import type { EscrowStatus } from "@prisma/client";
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
    <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-900">{order.title}</p>
          <p className="text-xs text-slate-500">
            {order.reference} · {order.sellerName} → {order.buyerName ?? "no buyer yet"}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Fee {order.feePercentApplied}% ·{" "}
            {new Date(order.createdAt).toLocaleDateString("en-NG")}
          </p>
        </div>
        <div className="text-right">
          <StatusBadge status={order.status} />
          <p className="mt-1 text-sm font-medium text-slate-900">
            {formatNaira(order.totalPaid)}
          </p>
        </div>
      </div>

      {overridable && (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="text-xs font-medium text-slate-500 underline hover:text-slate-700"
          >
            {open ? "Hide overrides" : "Admin overrides"}
          </button>
        </div>
      )}

      {open && overridable && (
        <div className="mt-3 space-y-3 rounded-lg bg-slate-50 p-3">
          <form action={releaseAction} className="flex items-center gap-2">
            <input type="hidden" name="reference" value={order.reference} />
            <input
              name="adminNotes"
              placeholder="Reason for forcing release"
              required
              className="flex-1 rounded-lg border border-slate-300 px-2 py-1 text-xs"
            />
            <SubmitButton
              pendingText="Releasing…"
              variant="secondary"
              className="w-auto px-3 py-1.5 text-xs"
            >
              Force Release
            </SubmitButton>
          </form>
          {releaseState.error && (
            <p className="text-xs text-rose-600">{releaseState.error}</p>
          )}

          <form action={refundAction} className="flex items-center gap-2">
            <input type="hidden" name="reference" value={order.reference} />
            <input
              name="adminNotes"
              placeholder="Reason for forcing refund"
              required
              className="flex-1 rounded-lg border border-slate-300 px-2 py-1 text-xs"
            />
            <SubmitButton
              pendingText="Refunding…"
              className="w-auto bg-rose-600 px-3 py-1.5 text-xs text-white hover:bg-rose-700"
            >
              Force Refund
            </SubmitButton>
          </form>
          {refundState.error && (
            <p className="text-xs text-rose-600">{refundState.error}</p>
          )}
        </div>
      )}
    </div>
  );
}
