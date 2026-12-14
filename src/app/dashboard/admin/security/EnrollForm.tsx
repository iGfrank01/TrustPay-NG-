"use client";

import { useActionState } from "react";
import { confirmMfaEnrollmentAction } from "@/app/actions/mfa";
import { SubmitButton } from "@/components/SubmitButton";

export function EnrollForm({
  qrDataUrl,
  secret,
}: {
  qrDataUrl: string;
  secret: string;
}) {
  const [state, formAction] = useActionState(confirmMfaEnrollmentAction, {});

  if (state.success && state.recoveryCodes) {
    return (
      <div className="space-y-4">
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          Two-factor authentication is now enabled.
        </p>
        <div>
          <p className="text-sm font-semibold text-slate-900">
            Save these recovery codes now — they are shown only once
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Each one can be used instead of your authenticator app if you lose access to it. Store
            them somewhere safe.
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 font-mono text-sm text-slate-800">
            {state.recoveryCodes.map((code) => (
              <span key={code}>{code}</span>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col items-center gap-3 rounded-xl bg-slate-50 p-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- a base64 data URL, not an optimizable remote image */}
        <img src={qrDataUrl} alt="Scan with your authenticator app" className="h-44 w-44" />
        <p className="text-center text-xs text-slate-500">
          Scan with Google Authenticator, Authy, or any TOTP app. Can&apos;t scan? Enter this key
          manually:
        </p>
        <code className="break-all rounded bg-white px-2 py-1 text-xs text-slate-700 ring-1 ring-slate-200">
          {secret}
        </code>
      </div>

      <form action={formAction} className="space-y-3">
        <div>
          <label className="block text-sm font-medium text-slate-700">
            Enter the 6-digit code to confirm
          </label>
          <input
            name="totpCode"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            placeholder="123456"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-center text-lg tracking-widest focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
        </div>
        {state.error && (
          <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{state.error}</p>
        )}
        <SubmitButton pendingText="Confirming…">Enable two-factor authentication</SubmitButton>
      </form>
    </div>
  );
}
