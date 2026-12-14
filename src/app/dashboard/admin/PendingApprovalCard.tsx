"use client";

import { useActionState } from "react";
import {
  approveFinancialApprovalAction,
  rejectFinancialApprovalAction,
  cancelFinancialApprovalAction,
  type ApprovalActionState,
} from "@/app/actions/admin";
import { SubmitButton } from "@/components/SubmitButton";
import { formatNaira } from "@/lib/money";

const ACTION_LABELS: Record<string, string> = {
  FORCE_RELEASE: "Force Release",
  FORCE_REFUND: "Force Refund",
  WALLET_ADJUSTMENT: "Wallet Adjustment",
  MANUAL_PAYOUT_APPROVAL: "Manual Payout",
};

export interface PendingApprovalView {
  id: string;
  actionType: string;
  targetType: string;
  amount: string;
  reason: string;
  initiatorLabel: string;
  createdAt: string;
  expiresAt: string;
  isOwnRequest: boolean;
}

const initial: ApprovalActionState = {};

export function PendingApprovalCard({ approval }: { approval: PendingApprovalView }) {
  const [approveState, approveAction] = useActionState(approveFinancialApprovalAction, initial);
  const [rejectState, rejectAction] = useActionState(rejectFinancialApprovalAction, initial);
  const [cancelState, cancelAction] = useActionState(cancelFinancialApprovalAction, initial);

  if (approveState.success || cancelState.success) return null;

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-amber-200">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-slate-900">
            {ACTION_LABELS[approval.actionType] ?? approval.actionType}
          </p>
          <p className="text-xs text-slate-500">
            Requested by {approval.initiatorLabel} ·{" "}
            {new Date(approval.createdAt).toLocaleString("en-NG")}
          </p>
          <p className="mt-1 text-xs text-slate-600">{approval.reason}</p>
        </div>
        <p className="shrink-0 text-sm font-bold text-amber-700">
          {formatNaira(approval.amount)}
        </p>
      </div>

      <p className="mt-2 text-[11px] text-slate-400">
        Expires {new Date(approval.expiresAt).toLocaleString("en-NG")}
      </p>

      {approval.isOwnRequest ? (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
          <p className="text-xs text-slate-500">
            You initiated this — a different admin must approve it.
          </p>
          <form action={cancelAction}>
            <input type="hidden" name="approvalId" value={approval.id} />
            <SubmitButton
              pendingText="Cancelling…"
              className="bg-slate-200 text-xs text-slate-700 hover:bg-slate-300"
            >
              Cancel request
            </SubmitButton>
          </form>
        </div>
      ) : (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <form
            action={approveAction}
            className="space-y-2 rounded-xl bg-emerald-50/60 p-3 ring-1 ring-emerald-100"
          >
            <input type="hidden" name="approvalId" value={approval.id} />
            <input
              name="totpCode"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="Your 6-digit code"
              required
              className="w-full rounded-lg border border-emerald-200 bg-white px-2 py-1.5 text-xs"
            />
            <SubmitButton
              pendingText="Approving…"
              className="bg-emerald-600 text-xs text-white hover:bg-emerald-700"
            >
              Approve &amp; execute
            </SubmitButton>
            {approveState.error && <p className="text-xs text-rose-600">{approveState.error}</p>}
          </form>

          <form
            action={rejectAction}
            className="space-y-2 rounded-xl bg-rose-50/60 p-3 ring-1 ring-rose-100"
          >
            <input type="hidden" name="approvalId" value={approval.id} />
            <input
              name="note"
              placeholder="Reason for rejecting"
              required
              className="w-full rounded-lg border border-rose-200 bg-white px-2 py-1.5 text-xs"
            />
            <SubmitButton
              pendingText="Rejecting…"
              className="bg-rose-600 text-xs text-white hover:bg-rose-700"
            >
              Reject
            </SubmitButton>
            {rejectState.error && <p className="text-xs text-rose-600">{rejectState.error}</p>}
            {rejectState.success && (
              <p className="text-xs font-medium text-slate-500">Rejected.</p>
            )}
          </form>
        </div>
      )}
      {cancelState.error && <p className="mt-2 text-xs text-rose-600">{cancelState.error}</p>}
    </div>
  );
}
