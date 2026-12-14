"use client";

import { useActionState } from "react";
import { verifyMfaLoginAction } from "@/app/actions/mfa";
import { SubmitButton } from "@/components/SubmitButton";

export function MfaVerifyForm() {
  const [state, formAction] = useActionState(verifyMfaLoginAction, {});

  return (
    <form action={formAction} className="space-y-4">
      <div>
        <label className="block text-sm font-medium text-slate-700">
          Authenticator code or recovery code
        </label>
        <input
          name="code"
          type="text"
          inputMode="text"
          autoComplete="one-time-code"
          autoFocus
          required
          placeholder="123456"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-center text-lg tracking-widest focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </div>

      {state.error && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {state.error}
        </p>
      )}

      <SubmitButton pendingText="Verifying…">Verify &amp; continue</SubmitButton>
    </form>
  );
}
