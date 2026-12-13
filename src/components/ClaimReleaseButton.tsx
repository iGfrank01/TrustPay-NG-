"use client";

import { useActionState } from "react";
import {
  claimAuthorizedReleaseAction,
  type ReleaseState,
} from "@/app/actions/escrow";
import { SubmitButton } from "@/components/SubmitButton";

const initialClaimState: ReleaseState = {};

/**
 * Seller side of the 1-tap handover handshake: shown once the buyer has
 * self-authorized receipt (buyerAuthorizedAt set) on a DISPATCHED order —
 * one tap claims the payout instantly, no OTP retyping required. Requires
 * the seller's own session (enforced server-side in claimAuthorizedReleaseAction).
 */
export function ClaimReleaseButton({
  reference,
  deliveryOtp,
}: {
  reference: string;
  deliveryOtp: string | null;
}) {
  const [state, action] = useActionState(
    claimAuthorizedReleaseAction,
    initialClaimState
  );
  return (
    <form action={action} className="space-y-1.5">
      <input type="hidden" name="reference" value={reference} />
      <div className="rounded-lg bg-emerald-50 px-3 py-2 text-center ring-1 ring-inset ring-emerald-600/20">
        <p className="text-xs font-medium text-emerald-700">
          Buyer Verified Handover Code
        </p>
        <p className="mt-0.5 text-lg font-bold tracking-widest text-emerald-800">
          {deliveryOtp ?? "✓"}
        </p>
      </div>
      {state.error && <p className="text-xs text-rose-600">{state.error}</p>}
      <SubmitButton
        pendingText="Releasing…"
        className="bg-emerald-600 py-2 text-xs hover:bg-emerald-700"
      >
        Release Funds Now
      </SubmitButton>
    </form>
  );
}
