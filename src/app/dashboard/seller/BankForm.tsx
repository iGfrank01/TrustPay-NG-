"use client";

import { useActionState, useEffect, useState } from "react";
import {
  setupSellerBankAction,
  requestWithdrawalOtpAction,
  confirmWithdrawalOtpAction,
  type BankDetailsState,
  type WithdrawOtpState,
  type WithdrawState,
} from "@/app/actions/escrow";
import { SubmitButton } from "@/components/SubmitButton";
import { formatNaira } from "@/lib/money";
import type { BankListItem } from "@/lib/paystack";

const bankInitial: BankDetailsState = {};
const otpRequestInitial: WithdrawOtpState = {};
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
  const [otpState, requestOtpAction] = useActionState(
    requestWithdrawalOtpAction,
    otpRequestInitial
  );
  const [withdrawState, confirmOtpAction] = useActionState(
    confirmWithdrawalOtpAction,
    withdrawInitial
  );

  const [otpRequested, setOtpRequested] = useState(false);
  useEffect(() => {
    if (otpState.otpRequested) setOtpRequested(true);
  }, [otpState.otpRequested]);

  const withdrawalDone = withdrawState.success;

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

      {withdrawalDone ? (
        <div className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
          {withdrawState.queued
            ? `Withdrawal request submitted — payouts process within ${payoutSlaHours} hour${payoutSlaHours === 1 ? "" : "s"}.`
            : "Withdrawal initiated."}
        </div>
      ) : !otpRequested ? (
        <form action={requestOtpAction}>
          {otpState.error && (
            <p className="mb-2 text-sm text-rose-600">{otpState.error}</p>
          )}
          <SubmitButton pendingText="Sending code…" disabled={!hasRecipient}>
            Withdraw to Bank
          </SubmitButton>
        </form>
      ) : (
        <form action={confirmOtpAction} className="space-y-2">
          <p className="text-sm text-slate-600">
            Enter the 6-digit code sent to your registered email/phone to
            confirm this withdrawal.
          </p>
          {otpState.deliveryError && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-inset ring-rose-600/20">
              {otpState.deliveryError}
            </p>
          )}
          {otpState.testOtp && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-inset ring-amber-600/20">
              Test mode (no email/SMS provider configured) — your code is{" "}
              <span className="font-mono font-bold tracking-widest">
                {otpState.testOtp}
              </span>
            </p>
          )}
          <input
            name="otp"
            inputMode="numeric"
            maxLength={6}
            placeholder="123456"
            required
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-center text-lg tracking-[0.3em] focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
          {withdrawState.error && (
            <p className="text-sm text-rose-600">{withdrawState.error}</p>
          )}
          <SubmitButton pendingText="Confirming…">
            Confirm Withdrawal
          </SubmitButton>
          <button
            type="button"
            onClick={() => setOtpRequested(false)}
            className="w-full text-center text-xs text-slate-500 underline"
          >
            Cancel
          </button>
        </form>
      )}
    </div>
  );
}
