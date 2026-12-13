"use client";

import { useActionState } from "react";
import {
  verifyDeliveryOtpAction,
  type VerifyOtpState,
} from "@/app/actions/escrow";
import { SubmitButton } from "@/components/SubmitButton";
import { WarningNotice } from "@/components/WarningNotice";

const initialState: VerifyOtpState = {};

export function OtpForm({
  reference,
  autoReleaseHours,
}: {
  reference: string;
  autoReleaseHours: number;
}) {
  const [state, formAction] = useActionState(
    verifyDeliveryOtpAction,
    initialState
  );

  if (state.success) {
    return (
      <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700 ring-1 ring-emerald-600/20">
        Delivery confirmed. The buyer now has {autoReleaseHours} hours to
        inspect the item before funds release automatically.
      </p>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="reference" value={reference} />
      <div>
        <label className="block text-sm font-medium text-slate-700">
          4-digit code from the buyer
        </label>
        <input
          name="otp"
          inputMode="numeric"
          maxLength={4}
          required
          placeholder="0000"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-center text-2xl font-semibold tracking-widest focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </div>
      {state.error && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {state.error}
        </p>
      )}
      <SubmitButton pendingText="Verifying…">Confirm Delivery</SubmitButton>
      <WarningNotice>
        Warning: Only confirm delivery after inspecting your item. Once
        confirmed, funds are permanently released to the seller and this
        action CANNOT be undone.
      </WarningNotice>
    </form>
  );
}
