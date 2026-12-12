"use client";

import { useActionState } from "react";
import {
  markPayoutPaidAction,
  type MarkPayoutPaidState,
} from "@/app/actions/admin";
import { SubmitButton } from "@/components/SubmitButton";
import { formatNaira } from "@/lib/money";

const initialState: MarkPayoutPaidState = {};

interface PayoutRequestCardProps {
  id: string;
  reference: string;
  amount: string;
  sellerName: string;
  reason: string | null;
  createdAt: string;
  paidAt?: string | null; // when set, renders as read-only history instead of a Mark Paid action
}

export function PayoutRequestCard({
  id,
  reference,
  amount,
  sellerName,
  reason,
  createdAt,
  paidAt,
}: PayoutRequestCardProps) {
  const [state, action] = useActionState(markPayoutPaidAction, initialState);

  if (state.success || paidAt) {
    return (
      <div className="flex items-center justify-between rounded-xl bg-emerald-50 p-4 text-sm text-emerald-700 ring-1 ring-emerald-600/20">
        <span>
          {formatNaira(amount)} to {sellerName} — {reference}
        </span>
        <span className="text-xs text-emerald-600">
          {paidAt ? `Paid ${new Date(paidAt).toLocaleString("en-NG")}` : "Marked paid"}
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-900/5">
      <div>
        <p className="text-sm font-semibold text-slate-900">
          {formatNaira(amount)} to {sellerName}
        </p>
        <p className="text-xs text-slate-500">
          {reference} · requested {new Date(createdAt).toLocaleString("en-NG")}
        </p>
        {reason && (
          <p className="mt-1 text-xs text-slate-400">Paystack: {reason}</p>
        )}
        {state.error && (
          <p className="mt-1 text-sm text-rose-600">{state.error}</p>
        )}
      </div>
      <form action={action}>
        <input type="hidden" name="id" value={id} />
        <SubmitButton pendingText="Marking…" variant="secondary">
          Mark Paid
        </SubmitButton>
      </form>
    </div>
  );
}
