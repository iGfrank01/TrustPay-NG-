"use client";

import { useActionState } from "react";
import {
  initializeEscrowPaymentAction,
  devSimulatePaymentAction,
  type CheckoutState,
} from "@/app/actions/escrow";
import { SubmitButton } from "@/components/SubmitButton";

const initialState: CheckoutState = {};

export function CheckoutForm({
  reference,
  showDevSimulate,
}: {
  reference: string;
  showDevSimulate: boolean;
}) {
  const [payState, payAction] = useActionState(
    initializeEscrowPaymentAction,
    initialState
  );
  const [devState, devAction] = useActionState(
    devSimulatePaymentAction,
    initialState
  );

  const error = payState.error || devState.error;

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

      {error && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
        </p>
      )}

      <SubmitButton pendingText="Redirecting to Paystack…">
        Pay Securely into Escrow
      </SubmitButton>

      {showDevSimulate && (
        <SubmitButton
          formAction={devAction}
          pendingText="Simulating…"
          variant="dev"
        >
          Dev: Simulate Payment
        </SubmitButton>
      )}
    </form>
  );
}
