"use client";

import { useActionState, useEffect, useState } from "react";
import {
  initializeEscrowPaymentAction,
  devSimulatePaymentAction,
  resolveBuyerBankAccountAction,
  type CheckoutState,
} from "@/app/actions/escrow";
import { SubmitButton } from "@/components/SubmitButton";
import { namesMatch } from "@/lib/nameMatch";
import { useLiveStatusPoll } from "@/lib/useLiveStatusPoll";
import type { BankListItem } from "@/lib/paystack";

const initialState: CheckoutState = {};

// Mirrors TEST_BANK_CODE in src/lib/paystack.ts (kept as a literal here rather
// than imported, since that module pulls in Node's `crypto` and isn't safe to
// bundle into a client component).
const TEST_BANK_CODE = "001";

export function CheckoutForm({
  reference,
  banks,
  showDevSimulate,
}: {
  reference: string;
  banks: BankListItem[];
  showDevSimulate: boolean;
}) {
  // Order starts PENDING_PAYMENT here; refreshes the page so it flips
  // straight to the Tracker the moment the webhook or redirect-fallback
  // funds it, without the buyer needing to reload manually.
  useLiveStatusPoll("PENDING_PAYMENT");

  const [payState, payAction] = useActionState(
    initializeEscrowPaymentAction,
    initialState
  );
  const [devState, devAction] = useActionState(
    devSimulatePaymentAction,
    initialState
  );

  const [buyerName, setBuyerName] = useState("");
  const [bankCode, setBankCode] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [resolvedAccountName, setResolvedAccountName] = useState<string | null>(null);
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);

  // Debounced live resolution as the buyer finishes typing their account
  // number — pure UX preview; the server action independently re-resolves
  // and re-checks the name match at submit time regardless.
  useEffect(() => {
    setResolvedAccountName(null);
    setResolveError(null);
    if (!bankCode || accountNumber.length !== 10) return;

    let cancelled = false;
    setResolving(true);
    const timer = setTimeout(async () => {
      const result = await resolveBuyerBankAccountAction(bankCode, accountNumber);
      if (cancelled) return;
      setResolving(false);
      if (result.accountName) setResolvedAccountName(result.accountName);
      else setResolveError(result.error ?? "Could not verify that account");
    }, 600);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [bankCode, accountNumber]);

  // The "001" Paystack Test Bank only ever appears in this list in test mode
  // (lib/paystack.ts's listBanks) and always resolves to a fixed stub name,
  // so it can never genuinely match a real buyer's name — skip the check.
  const nameMismatch =
    resolvedAccountName !== null &&
    buyerName.trim().length > 0 &&
    bankCode !== TEST_BANK_CODE &&
    !namesMatch(buyerName, resolvedAccountName);

  const error = payState.error || devState.error;
  const canPay = Boolean(resolvedAccountName) && !nameMismatch;

  return (
    <form action={payAction} className="space-y-4">
      <input type="hidden" name="reference" value={reference} />

      <div>
        <label className="block text-sm font-medium text-slate-700">
          Your name
        </label>
        <input
          name="buyerName"
          required
          placeholder="Full name"
          value={buyerName}
          onChange={(e) => setBuyerName(e.target.value)}
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-700">
          Phone number
        </label>
        <input
          name="buyerPhone"
          type="tel"
          required
          placeholder="08012345678"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-700">
          Delivery address
        </label>
        <textarea
          name="deliveryAddress"
          required
          rows={2}
          placeholder="Street, city, state"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </div>

      <div className="border-t border-slate-100 pt-4">
        <label className="block text-sm font-medium text-slate-700">
          Refund Bank Details{" "}
          <span className="font-normal text-slate-400">
            (Required for Buyer Protection)
          </span>
        </label>
        <p className="mt-1 text-xs text-slate-500">
          If you&apos;re ever refunded, it can only go back to an account in
          your own name.
        </p>

        <select
          name="buyerBankCode"
          required
          value={bankCode}
          onChange={(e) => {
            setBankCode(e.target.value);
            setBankName(e.target.selectedOptions[0]?.text ?? "");
          }}
          className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        >
          <option value="">Select your bank</option>
          {banks.map((b) => (
            <option key={b.code} value={b.code}>
              {b.name}
            </option>
          ))}
        </select>
        <input type="hidden" name="buyerBankName" value={bankName} />

        <input
          name="buyerAccountNumber"
          inputMode="numeric"
          maxLength={10}
          placeholder="10-digit account number"
          required
          value={accountNumber}
          onChange={(e) =>
            setAccountNumber(e.target.value.replace(/\D/g, "").slice(0, 10))
          }
          className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
        <input type="hidden" name="buyerAccountName" value={resolvedAccountName ?? ""} />

        {resolving && (
          <p className="mt-1.5 text-xs text-slate-400">Verifying account…</p>
        )}
        {resolveError && (
          <p className="mt-1.5 text-xs text-rose-600">{resolveError}</p>
        )}
        {resolvedAccountName && !nameMismatch && (
          <p className="mt-1.5 text-xs font-medium text-emerald-700">
            Verified: {resolvedAccountName}
          </p>
        )}
        {nameMismatch && (
          <p className="mt-1.5 text-xs font-medium text-rose-600">
            Your full name must match the verified bank account name so
            refunds can only be sent back to you.
          </p>
        )}
      </div>

      {error && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
        </p>
      )}

      <SubmitButton pendingText="Redirecting to Paystack…" disabled={!canPay}>
        Pay Securely into Escrow
      </SubmitButton>

      {showDevSimulate && (
        <SubmitButton
          formAction={devAction}
          pendingText="Simulating…"
          variant="dev"
          disabled={!canPay}
        >
          Dev: Simulate Payment
        </SubmitButton>
      )}
    </form>
  );
}
