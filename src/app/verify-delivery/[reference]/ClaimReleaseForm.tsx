"use client";

import { useActionState } from "react";
import {
  claimAuthorizedReleaseAction,
  type ReleaseState,
} from "@/app/actions/escrow";
import { SubmitButton } from "@/components/SubmitButton";

const initialState: ReleaseState = {};

/** Seller-side 1-tap claim once the buyer has already self-authorized receipt — no OTP retyping. */
export function ClaimReleaseForm({
  reference,
  deliveryOtp,
}: {
  reference: string;
  deliveryOtp: string | null;
}) {
  const [state, formAction] = useActionState(
    claimAuthorizedReleaseAction,
    initialState
  );

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="reference" value={reference} />
      <div className="rounded-lg bg-emerald-50 px-4 py-3 text-center ring-1 ring-inset ring-emerald-600/20">
        <p className="text-sm font-medium text-emerald-700">
          Buyer Verified Handover Code
        </p>
        <p className="mt-1 text-2xl font-bold tracking-widest text-emerald-800">
          {deliveryOtp ?? "✓"}
        </p>
        <p className="mt-1 text-xs text-emerald-700">
          Ready to release — no code entry needed.
        </p>
      </div>
      {state.error && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {state.error}
        </p>
      )}
      <SubmitButton pendingText="Releasing…">Release Funds Now</SubmitButton>
    </form>
  );
}
