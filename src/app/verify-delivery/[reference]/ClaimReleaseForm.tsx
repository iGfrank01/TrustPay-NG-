"use client";

import { useActionState } from "react";
import {
  claimAuthorizedReleaseAction,
  type ReleaseState,
} from "@/app/actions/escrow";
import { SubmitButton } from "@/components/SubmitButton";

const initialState: ReleaseState = {};

/** Seller-side 1-tap claim once the buyer has already self-authorized receipt — no OTP retyping. */
export function ClaimReleaseForm({ reference }: { reference: string }) {
  const [state, formAction] = useActionState(
    claimAuthorizedReleaseAction,
    initialState
  );

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="reference" value={reference} />
      <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
        ✓ Buyer Verified Receipt — ready to release, no code needed.
      </p>
      {state.error && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {state.error}
        </p>
      )}
      <SubmitButton pendingText="Releasing…">Release Funds Now</SubmitButton>
    </form>
  );
}
