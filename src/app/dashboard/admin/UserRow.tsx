"use client";

import { useActionState, useState } from "react";
import { BadgeCheck, ShieldOff, Wallet as WalletIcon, Percent, KeyRound } from "lucide-react";
import {
  verifyVendorAction,
  setCustomFeeAction,
  suspendUserAction,
  unsuspendUserAction,
  adjustWalletAction,
  resetUserPasswordAction,
  type UserActionState,
  type ResetPasswordState,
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
const initialReset: ResetPasswordState = {};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (parts[0]?.[0] ?? "").concat(parts[1]?.[0] ?? "").toUpperCase() || "?";
}

function ActionButton({
  onClick,
  variant = "neutral",
  children,
}: {
  onClick: () => void;
  variant?: "neutral" | "danger" | "success";
  children: React.ReactNode;
}) {
  const styles = {
    neutral: "bg-slate-50 text-slate-600 ring-slate-200 hover:bg-slate-100",
    danger: "bg-rose-50 text-rose-600 ring-rose-200 hover:bg-rose-100",
    success: "bg-emerald-50 text-emerald-600 ring-emerald-200 hover:bg-emerald-100",
  }[variant];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold ring-1 ring-inset transition-colors ${styles}`}
    >
      {children}
    </button>
  );
}

export function UserRow({ user }: { user: UserView }) {
  const [walletOpen, setWalletOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [feeOpen, setFeeOpen] = useState(false);
  const [suspendOpen, setSuspendOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);

  const [verifyState, verifyAction] = useActionState(verifyVendorAction, initial);
  const [feeState, feeAction] = useActionState(setCustomFeeAction, initial);
  const [suspendState, suspendAction] = useActionState(suspendUserAction, initial);
  const [unsuspendState, unsuspendAction] = useActionState(
    unsuspendUserAction,
    initial
  );
  const [adjustState, adjustAction] = useActionState(adjustWalletAction, initial);
  const [resetState, resetAction] = useActionState(
    resetUserPasswordAction,
    initialReset
  );

  const anyError =
    verifyState.error ||
    feeState.error ||
    suspendState.error ||
    unsuspendState.error ||
    adjustState.error ||
    resetState.error;

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5 sm:p-5">
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-bold text-white">
          {initials(user.businessName || user.fullName)}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="truncate text-sm font-semibold text-slate-900">
              {user.businessName || user.fullName}
            </p>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              {user.role}
            </span>
            {user.isVerifiedVendor && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-600/20">
                <BadgeCheck className="h-3 w-3" /> Verified
              </span>
            )}
            {user.isSuspended && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-600/20">
                <ShieldOff className="h-3 w-3" /> Suspended
              </span>
            )}
          </div>
          <p className="truncate text-xs text-slate-500">
            {user.email} · {user.phone}
          </p>
          <p className="mt-0.5 truncate text-xs text-slate-400">
            {user.accountName
              ? `${user.accountName} (${user.accountNumber})`
              : "No bank details"}
          </p>
          <p className="mt-0.5 text-xs text-slate-400">
            {user.orderCount} order{user.orderCount === 1 ? "" : "s"} ·{" "}
            {user.disputeCount} dispute{user.disputeCount === 1 ? "" : "s"}
            {user.customFeePercent != null && (
              <span className="ml-1 inline-flex items-center gap-0.5 rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600">
                <Percent className="h-2.5 w-2.5" />
                {user.customFeePercent}% custom fee
              </span>
            )}
          </p>
          {user.isSuspended && user.suspendedReason && (
            <p className="mt-1 text-xs text-rose-500">
              Reason: {user.suspendedReason}
            </p>
          )}
        </div>

        <div className="shrink-0 text-right">
          <p className="text-sm font-bold text-slate-900">
            {formatNaira(user.walletBalance)}
          </p>
          <p className="text-[10px] uppercase tracking-wide text-slate-400">wallet</p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <ActionButton onClick={() => setWalletOpen((v) => !v)}>
          <WalletIcon className="h-3.5 w-3.5" />
          {walletOpen ? "Hide Wallet" : "Inspect Wallet"}
        </ActionButton>

        <ActionButton onClick={() => setAdjustOpen((v) => !v)}>
          Credit / Debit (₦)
        </ActionButton>

        {user.role === "SELLER" ? (
          <>
            <form action={verifyAction}>
              <input type="hidden" name="userId" value={user.id} />
              <button
                type="submit"
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-600 ring-1 ring-inset ring-emerald-200 transition-colors hover:bg-emerald-100"
              >
                <BadgeCheck className="h-3.5 w-3.5" />
                {user.isVerifiedVendor ? "Unverify" : "Verify Vendor"}
              </button>
            </form>

            <ActionButton onClick={() => setFeeOpen((v) => !v)}>
              <Percent className="h-3.5 w-3.5" />
              Custom Fee %
            </ActionButton>
          </>
        ) : (
          <div className="hidden sm:block" />
        )}

        {user.isSuspended ? (
          <form action={unsuspendAction}>
            <input type="hidden" name="userId" value={user.id} />
            <button
              type="submit"
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-600 ring-1 ring-inset ring-emerald-200 transition-colors hover:bg-emerald-100"
            >
              Unfreeze Account
            </button>
          </form>
        ) : (
          <ActionButton variant="danger" onClick={() => setSuspendOpen((v) => !v)}>
            <ShieldOff className="h-3.5 w-3.5" />
            Suspend
          </ActionButton>
        )}

        <ActionButton onClick={() => setResetOpen((v) => !v)}>
          <KeyRound className="h-3.5 w-3.5" />
          Reset Password
        </ActionButton>
      </div>

      {anyError && <p className="mt-2 text-xs text-rose-600">{anyError}</p>}

      {feeOpen && (
        <form
          action={feeAction}
          className="mt-3 space-y-1.5 rounded-xl bg-indigo-50/60 p-3 ring-1 ring-indigo-100"
        >
          <input type="hidden" name="userId" value={user.id} />
          <label className="block text-[11px] font-medium text-indigo-700">
            Custom Fee % (e.g. 1.5 for 1.5%, leave blank for default)
          </label>
          <div className="flex items-center gap-2">
            <input
              name="customFeePercent"
              type="number"
              step="0.1"
              min="0"
              max="100"
              defaultValue={user.customFeePercent ?? ""}
              placeholder="e.g. 1.5"
              className="w-40 rounded-lg border border-indigo-200 bg-white px-2 py-1.5 text-xs"
            />
            <SubmitButton pendingText="Saving…" className="w-auto px-3 py-1.5 text-xs">
              Save
            </SubmitButton>
          </div>
        </form>
      )}

      {adjustOpen && (
        <form
          action={adjustAction}
          className="mt-3 space-y-2 rounded-xl bg-blue-50/60 p-3 ring-1 ring-blue-100"
        >
          <input type="hidden" name="userId" value={user.id} />
          <label className="block text-[11px] font-medium text-blue-700">
            Credit / Debit Wallet (₦) — a direct Naira balance adjustment, separate
            from the fee % override above
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <select
              name="direction"
              className="rounded-lg border border-blue-200 bg-white px-2 py-1.5 text-xs"
            >
              <option value="CREDIT">Credit (+)</option>
              <option value="DEBIT">Debit (−)</option>
            </select>
            <input
              name="amount"
              type="number"
              step="0.01"
              min="0"
              required
              placeholder="Amount in ₦"
              className="w-32 rounded-lg border border-blue-200 bg-white px-2 py-1.5 text-xs"
            />
            <input
              name="reason"
              required
              placeholder="Reason for this adjustment"
              className="min-w-[10rem] flex-1 rounded-lg border border-blue-200 bg-white px-2 py-1.5 text-xs"
            />
            <SubmitButton pendingText="Saving…" className="w-auto px-3 py-1.5 text-xs">
              Apply
            </SubmitButton>
          </div>
        </form>
      )}

      {suspendOpen && (
        <form
          action={suspendAction}
          className="mt-3 flex items-center gap-2 rounded-xl bg-rose-50 p-3 ring-1 ring-rose-100"
        >
          <input type="hidden" name="userId" value={user.id} />
          <input
            name="reason"
            placeholder="Reason (shown to the user)"
            className="flex-1 rounded-lg border border-rose-200 bg-white px-2 py-1.5 text-xs"
          />
          <SubmitButton
            pendingText="Suspending…"
            className="w-auto bg-rose-600 px-3 py-1.5 text-xs text-white hover:bg-rose-700"
          >
            Confirm Suspend
          </SubmitButton>
        </form>
      )}

      {resetOpen && (
        <div className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
          {resetState.newPassword ? (
            <div className="rounded-lg bg-amber-50 p-2.5 ring-1 ring-amber-200">
              <p className="text-[11px] font-medium text-amber-800">
                New temporary password (shown once — copy it now):
              </p>
              <p className="mt-1 select-all font-mono text-sm font-bold tracking-wide text-amber-900">
                {resetState.newPassword}
              </p>
            </div>
          ) : (
            <form action={resetAction} className="flex items-center gap-2">
              <input type="hidden" name="userId" value={user.id} />
              <p className="flex-1 text-[11px] text-slate-500">
                Generates a new random password for this account. Share it with
                the user securely — it won&apos;t be shown again.
              </p>
              <SubmitButton
                pendingText="Resetting…"
                className="w-auto px-3 py-1.5 text-xs"
              >
                Generate New Password
              </SubmitButton>
            </form>
          )}
        </div>
      )}

      {walletOpen && (
        <div className="mt-3 space-y-1.5 rounded-xl bg-slate-50 p-3 text-xs">
          {user.ledger.length === 0 && (
            <p className="text-slate-400">No ledger entries yet.</p>
          )}
          {user.ledger.map((entry) => (
            <div key={entry.id} className="flex items-center justify-between gap-2">
              <span className="truncate text-slate-600">
                {entry.type === "CREDIT" ? "+" : "−"}
                {formatNaira(entry.amount)} — {entry.description}
              </span>
              <span className="shrink-0 text-slate-400">
                {new Date(entry.createdAt).toLocaleDateString("en-NG")}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
