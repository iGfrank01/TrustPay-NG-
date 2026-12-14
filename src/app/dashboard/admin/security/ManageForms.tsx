"use client";

import { useActionState } from "react";
import {
  disableMfaAction,
  regenerateRecoveryCodesAction,
  resetAdminMfaAction,
} from "@/app/actions/mfa";
import { SubmitButton } from "@/components/SubmitButton";

export function RegenerateCodesForm() {
  const [state, formAction] = useActionState(regenerateRecoveryCodesAction, {});

  if (state.recoveryCodes) {
    return (
      <div className="space-y-2">
        <p className="text-sm font-semibold text-slate-900">
          New recovery codes — save them now, shown only once
        </p>
        <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 font-mono text-sm text-slate-800">
          {state.recoveryCodes.map((code) => (
            <span key={code}>{code}</span>
          ))}
        </div>
      </div>
    );
  }

  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input
        name="totpCode"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        placeholder="6-digit code"
        required
        className="w-32 rounded-lg border border-slate-300 px-2 py-1.5 text-center text-sm"
      />
      <SubmitButton
        pendingText="Regenerating…"
        className="bg-slate-700 text-xs text-white hover:bg-slate-800"
      >
        Regenerate recovery codes
      </SubmitButton>
      {state.error && <p className="w-full text-xs text-rose-600">{state.error}</p>}
    </form>
  );
}

export function DisableMfaForm() {
  const [state, formAction] = useActionState(disableMfaAction, {});

  if (state.success) {
    return (
      <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
        Two-factor authentication has been disabled for your account.
      </p>
    );
  }

  return (
    <form action={formAction} className="space-y-2 rounded-xl bg-rose-50/60 p-3 ring-1 ring-rose-100">
      <p className="text-xs font-medium text-rose-800">Disable two-factor authentication</p>
      <input
        name="password"
        type="password"
        placeholder="Your password"
        required
        className="w-full rounded-lg border border-rose-200 bg-white px-2 py-1.5 text-xs"
      />
      <input
        name="totpCode"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        placeholder="6-digit code"
        required
        className="w-full rounded-lg border border-rose-200 bg-white px-2 py-1.5 text-xs"
      />
      <SubmitButton
        pendingText="Disabling…"
        className="bg-rose-600 text-xs text-white hover:bg-rose-700"
      >
        Disable two-factor authentication
      </SubmitButton>
      {state.error && <p className="text-xs text-rose-600">{state.error}</p>}
    </form>
  );
}

export function ResetOtherAdminMfaForm({
  userId,
  label,
}: {
  userId: string;
  label: string;
}) {
  const [state, formAction] = useActionState(resetAdminMfaAction, {});

  return (
    <form action={formAction} className="flex items-center justify-between gap-2 py-1">
      <input type="hidden" name="userId" value={userId} />
      <span className="truncate text-xs text-slate-600">{label}</span>
      {state.success ? (
        <span className="text-xs font-medium text-emerald-600">MFA reset</span>
      ) : (
        <SubmitButton
          pendingText="Resetting…"
          className="shrink-0 bg-slate-200 text-xs text-slate-700 hover:bg-slate-300"
        >
          Reset MFA
        </SubmitButton>
      )}
      {state.error && <p className="text-xs text-rose-600">{state.error}</p>}
    </form>
  );
}
