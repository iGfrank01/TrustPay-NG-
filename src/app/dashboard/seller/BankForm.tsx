"use client";

import { useActionState } from "react";
import {
  setupSellerBankAction,
  withdrawToBankAction,
  type BankDetailsState,
  type WithdrawState,
} from "@/app/actions/escrow";
import { SubmitButton } from "@/components/SubmitButton";
import { formatNaira } from "@/lib/money";
import type { BankListItem } from "@/lib/paystack";

const bankInitial: BankDetailsState = {};
const withdrawInitial: WithdrawState = {};

export function BankForm({
  banks,
  accountName,
  walletBalance,
  hasRecipient,
  payoutSlaHours,
}: {
  banks: BankListItem[];
  accountName: string | null;
  walletBalance: string;
  hasRecipient: boolean;
  payoutSlaHours: number;
}) {
  const [bankState, bankAction] = useActionState(
    setupSellerBankAction,
    bankInitial
  );
  const [withdrawState, withdrawAction] = useActionState(
    withdrawToBankAction,
    withdrawInitial
  );

  return (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between">
        <span className="text-sm text-slate-500">Wallet balance</span>
        <span className="text-lg font-semibold text-slate-900">
          {formatNaira(walletBalance)}
        </span>
      </div>

      {accountName ? (
        <p className="text-sm text-slate-600">
          Payouts go to{" "}
          <span className="font-medium text-slate-900">{accountName}</span>
        </p>
      ) : (
        <form action={bankAction} className="space-y-3">
          <select
            name="bankCode"
            required
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          >
            <option value="">Select your bank</option>
            {banks.map((b) => (
              <option key={b.code} value={b.code}>
                {b.name}
              </option>
            ))}
          </select>
          <input
            name="accountNumber"
            placeholder="10-digit account number"
            required
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
          {bankState.error && (
            <p className="text-sm text-rose-600">{bankState.error}</p>
          )}
          <SubmitButton pendingText="Verifying…" variant="secondary">
            Save Bank Details
          </SubmitButton>
        </form>
      )}

      <form action={withdrawAction}>
        {withdrawState.error && (
          <p className="mb-2 text-sm text-rose-600">{withdrawState.error}</p>
        )}
        {withdrawState.success && withdrawState.queued && (
          <p className="mb-2 text-sm text-emerald-600">
            Withdrawal request submitted — payouts process within{" "}
            {payoutSlaHours} hour{payoutSlaHours === 1 ? "" : "s"}.
          </p>
        )}
        {withdrawState.success && !withdrawState.queued && (
          <p className="mb-2 text-sm text-emerald-600">
            Withdrawal initiated.
          </p>
        )}
        <SubmitButton pendingText="Withdrawing…" disabled={!hasRecipient}>
          Withdraw to Bank
        </SubmitButton>
      </form>
    </div>
  );
}
