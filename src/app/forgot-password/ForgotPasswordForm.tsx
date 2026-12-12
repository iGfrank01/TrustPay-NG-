"use client";

import { useActionState } from "react";
import {
  requestPasswordResetAction,
  type ForgotPasswordState,
} from "@/app/actions/auth";
import { SubmitButton } from "@/components/SubmitButton";

const initialState: ForgotPasswordState = {};

export function ForgotPasswordForm() {
  const [state, formAction] = useActionState(requestPasswordResetAction, initialState);

  if (state.success) {
    return (
      <div className="space-y-3">
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 ring-1 ring-emerald-600/20">
          If an account exists for that email, a reset link has been sent.
        </p>
        {state.devResetUrl && (
          <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 ring-1 ring-amber-200">
            <p className="font-semibold">
              Dev/test mode — email and SMS aren&apos;t configured yet, so here&apos;s
              your reset link directly:
            </p>
            <a
              href={state.devResetUrl}
              className="mt-1 block break-all text-amber-900 underline"
            >
              {state.devResetUrl}
            </a>
          </div>
        )}
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      <div>
        <label className="block text-sm font-medium text-slate-700">Email</label>
        <input
          name="email"
          type="email"
          required
          placeholder="you@yourshop.com"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </div>

      {state.error && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {state.error}
        </p>
      )}

      <SubmitButton pendingText="Sending…">Send Reset Link</SubmitButton>
    </form>
  );
}
