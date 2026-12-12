"use client";

import { useActionState, useState } from "react";
import {
  verifyVendorAction,
  setCustomFeeAction,
  suspendUserAction,
  unsuspendUserAction,
  type UserActionState,
} from "@/app/actions/admin";
import { SubmitButton } from "@/components/SubmitButton";
import { formatNaira } from "@/lib/money";

export interface LedgerEntryView {
  id: string;
  type: string;
  amount: string;
  balanceAfter: string;
  description: string;
  createdAt: string;
}

export interface UserView {
  id: string;
  fullName: string;
  businessName: string | null;
  email: string;
  phone: string;
  role: string;
  bankCode: string | null;
  accountNumber: string | null;
  accountName: string | null;
  walletBalance: string;
  isSuspended: boolean;
  suspendedReason: string | null;
  isVerifiedVendor: boolean;
  customFeePercent: number | null;
  orderCount: number;
  disputeCount: number;
  ledger: LedgerEntryView[];
}

const initial: UserActionState = {};

export function UserRow({ user }: { user: UserView }) {
  const [walletOpen, setWalletOpen] = useState(false);
  const [feeOpen, setFeeOpen] = useState(false);
  const [suspendOpen, setSuspendOpen] = useState(false);

  const [verifyState, verifyAction] = useActionState(verifyVendorAction, initial);
  const [feeState, feeAction] = useActionState(setCustomFeeAction, initial);
  const [suspendState, suspendAction] = useActionState(suspendUserAction, initial);
  const [unsuspendState, unsuspendAction] = useActionState(
    unsuspendUserAction,
    initial
  );

  return (
    <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            {user.businessName || user.fullName}
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-500">
              {user.role}
            </span>
            {user.isVerifiedVendor && (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-600/20">
                Verified
              </span>
            )}
            {user.isSuspended && (
              <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-medium text-rose-700 ring-1 ring-rose-600/20">
                Suspended
              </span>
            )}
          </p>
          <p className="text-xs text-slate-500">
            {user.email} · {user.phone}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {user.accountName
              ? `${user.accountName} (${user.accountNumber})`
              : "No bank details"}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {user.orderCount} order{user.orderCount === 1 ? "" : "s"} ·{" "}
            {user.disputeCount} dispute{user.disputeCount === 1 ? "" : "s"}
            {user.customFeePercent != null && (
              <> · custom fee {user.customFeePercent}%</>
            )}
          </p>
          {user.isSuspended && user.suspendedReason && (
            <p className="mt-1 text-xs text-rose-500">
              Reason: {user.suspendedReason}
            </p>
          )}
        </div>

        <div className="text-right">
          <p className="text-sm font-semibold text-slate-900">
            {formatNaira(user.walletBalance)}
          </p>
          <p className="text-xs text-slate-400">wallet balance</p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        <button
          type="button"
          onClick={() => setWalletOpen((v) => !v)}
          className="rounded-lg px-2.5 py-1 font-medium text-slate-600 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
        >
          {walletOpen ? "Hide Wallet" : "Inspect Wallet"}
        </button>

        {user.role === "SELLER" && (
          <>
            <form action={verifyAction}>
              <input type="hidden" name="userId" value={user.id} />
              <button
                type="submit"
                className="rounded-lg px-2.5 py-1 font-medium text-emerald-700 ring-1 ring-inset ring-emerald-300 hover:bg-emerald-50"
              >
                {user.isVerifiedVendor ? "Unverify Vendor" : "Verify Vendor"}
              </button>
            </form>

            <button
              type="button"
              onClick={() => setFeeOpen((v) => !v)}
              className="rounded-lg px-2.5 py-1 font-medium text-slate-600 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
            >
              Set Custom Fee %
            </button>
          </>
        )}

        {user.isSuspended ? (
          <form action={unsuspendAction}>
            <input type="hidden" name="userId" value={user.id} />
            <button
              type="submit"
              className="rounded-lg px-2.5 py-1 font-medium text-emerald-700 ring-1 ring-inset ring-emerald-300 hover:bg-emerald-50"
            >
              Unfreeze Account
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setSuspendOpen((v) => !v)}
            className="rounded-lg px-2.5 py-1 font-medium text-rose-600 ring-1 ring-inset ring-rose-300 hover:bg-rose-50"
          >
            Suspend Account
          </button>
        )}
      </div>

      {(verifyState.error || feeState.error || suspendState.error || unsuspendState.error) && (
        <p className="mt-2 text-xs text-rose-600">
          {verifyState.error || feeState.error || suspendState.error || unsuspendState.error}
        </p>
      )}

      {feeOpen && (
        <form
          action={feeAction}
          className="mt-3 flex items-center gap-2 rounded-lg bg-slate-50 p-3"
        >
          <input type="hidden" name="userId" value={user.id} />
          <input
            name="customFeePercent"
            type="number"
            step="0.1"
            min="0"
            max="100"
            defaultValue={user.customFeePercent ?? ""}
            placeholder="Leave blank to clear"
            className="w-40 rounded-lg border border-slate-300 px-2 py-1 text-xs"
          />
          <SubmitButton pendingText="Saving…" className="w-auto px-3 py-1.5 text-xs">
            Save
          </SubmitButton>
        </form>
      )}

      {suspendOpen && (
        <form
          action={suspendAction}
          className="mt-3 flex items-center gap-2 rounded-lg bg-rose-50 p-3"
        >
          <input type="hidden" name="userId" value={user.id} />
          <input
            name="reason"
            placeholder="Reason (shown to the user)"
            className="flex-1 rounded-lg border border-rose-200 px-2 py-1 text-xs"
          />
          <SubmitButton
            pendingText="Suspending…"
            className="w-auto bg-rose-600 px-3 py-1.5 text-xs text-white hover:bg-rose-700"
          >
            Confirm Suspend
          </SubmitButton>
        </form>
      )}

      {walletOpen && (
        <div className="mt-3 space-y-1.5 rounded-lg bg-slate-50 p-3 text-xs">
          {user.ledger.length === 0 && (
            <p className="text-slate-400">No ledger entries yet.</p>
          )}
          {user.ledger.map((entry) => (
            <div key={entry.id} className="flex items-center justify-between">
              <span className="text-slate-600">
                {entry.type === "CREDIT" ? "+" : "−"}
                {formatNaira(entry.amount)} — {entry.description}
              </span>
              <span className="text-slate-400">
                {new Date(entry.createdAt).toLocaleDateString("en-NG")}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
