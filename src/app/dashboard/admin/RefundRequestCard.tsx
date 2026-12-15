"use client";

import { useActionState } from "react";
import {
  markRefundPaidAction,
  type MarkRefundPaidState,
} from "@/app/actions/admin";
import { SubmitButton } from "@/components/SubmitButton";
import { formatNaira } from "@/lib/money";

const initialState: MarkRefundPaidState = {};

const REFUND_STATUS_LABEL: Record<string, string> = {
  PENDING_MANUAL: "Needs manual payout",
  REFUND_PENDING: "Decided — awaiting Paystack",
  REFUND_SUBMITTED: "Submitted — unconfirmed",
  REFUND_SUCCESS: "Confirmed by Paystack",
  PAID: "Manually confirmed paid",
};

interface RefundRequestCardProps {
  reference: string;
  title: string;
  buyerName: string | null;
  amount: string;
  bankName: string | null;
  accountNumber: string | null;
  accountName: string | null;
  createdAt: string;
  paidAt?: string | null; // when set, renders as read-only history instead of a Mark Refund Paid action
  refundStatus?: string | null;
}

export function RefundRequestCard({
  reference,
  title,
  buyerName,
  amount,
  bankName,
  accountNumber,
  accountName,
  createdAt,
  paidAt,
  refundStatus,
}: RefundRequestCardProps) {
  const [state, action] = useActionState(markRefundPaidAction, initialState);

  // REFUND_SUCCESS means Paystack itself already confirmed the refund
  // processed — nothing for an admin to do, same as a manually-marked PAID.
  if (state.success || paidAt || refundStatus === "REFUND_SUCCESS") {
    return (
      <div className="flex items-center justify-between rounded-xl bg-emerald-50 p-4 text-sm text-emerald-700 ring-1 ring-emerald-600/20">
        <span>
          {formatNaira(amount)} to {buyerName ?? "buyer"} — {reference}
        </span>
        <span className="text-xs text-emerald-600">
          {paidAt
            ? `Paid ${new Date(paidAt).toLocaleString("en-NG")}`
            : refundStatus === "REFUND_SUCCESS"
            ? "Confirmed by Paystack"
            : "Marked paid"}
        </span>
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-900/5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-900">
            {formatNaira(amount)} refund — {title}
          </p>
          <p className="text-xs text-slate-500">
            {reference} · {buyerName ?? "Buyer"} · requested{" "}
            {new Date(createdAt).toLocaleString("en-NG")}
          </p>
          {refundStatus && REFUND_STATUS_LABEL[refundStatus] && (
            <p className="mt-1 text-xs font-medium text-amber-600">
              {REFUND_STATUS_LABEL[refundStatus]}
            </p>
          )}
        </div>
      </div>

      <div className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
        <p>
          <span className="text-slate-400">Bank:</span> {bankName ?? "—"}
        </p>
        <p>
          <span className="text-slate-400">Account number:</span>{" "}
          {accountNumber ?? "—"}
        </p>
        <p>
          <span className="text-slate-400">Account name:</span>{" "}
          {accountName ?? "—"}
        </p>
      </div>

      {state.error && <p className="mt-2 text-sm text-rose-600">{state.error}</p>}
      {state.pendingApproval && (
        <p className="mt-2 text-sm text-amber-600">
          This amount needs a second admin&apos;s approval — queued under
          Pending Financial Approvals.
        </p>
      )}

      <form action={action} className="mt-3">
        <input type="hidden" name="reference" value={reference} />
        <SubmitButton
          pendingText="Marking…"
          variant="secondary"
          disabled={state.pendingApproval}
        >
          {state.pendingApproval ? "Awaiting approval" : "Mark Refund Paid"}
        </SubmitButton>
      </form>
    </div>
  );
}
