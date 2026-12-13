"use client";

import { useActionState, useEffect, useState } from "react";
import {
  verifySignupOtpAction,
  resendSignupOtpAction,
  type SignupOtpState,
} from "@/app/actions/auth";
import { SubmitButton } from "@/components/SubmitButton";

const initialVerifyState: SignupOtpState = {};

/**
 * Shared 6-digit sign-up OTP entry step — used inline on /login right after
 * a fresh sign-up, and standalone on /verify-signup for a returning,
 * not-yet-verified seller. Rendering (not navigating) on the sign-up path
 * is what lets the dev test-OTP notice below survive without a redirect.
 */
export function SignupOtpStep({
  email,
  initialTestOtp,
  initialDeliveryError,
  resendCooldownSeconds,
}: {
  email: string;
  initialTestOtp?: string;
  initialDeliveryError?: string;
  resendCooldownSeconds: number;
}) {
  const [verifyState, verifyAction] = useActionState(verifySignupOtpAction, initialVerifyState);
  const [resendState, resendAction] = useActionState(resendSignupOtpAction, initialVerifyState);
  const [cooldown, setCooldown] = useState(resendCooldownSeconds);
  const testOtp = resendState.testOtp ?? initialTestOtp;
  const deliveryError = resendState.deliveryError ?? initialDeliveryError;

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  // Restart the visual cooldown whenever a fresh code is actually sent.
  useEffect(() => {
    if (resendState.testOtp !== undefined || resendState.error === undefined) {
      setCooldown(resendCooldownSeconds);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resendState]);

  return (
    <div>
      <div className="mt-5 text-center">
        <h1 className="text-lg font-semibold text-slate-900">Verify your account</h1>
        <p className="mt-1 text-sm text-slate-500">
          Enter the 6-digit code sent to <span className="font-medium text-slate-700">{email}</span>.
        </p>
      </div>

      {deliveryError && (
        <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-center text-xs text-rose-700 ring-1 ring-rose-200">
          {deliveryError}
        </p>
      )}

      {testOtp && (
        <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-center text-xs text-amber-700 ring-1 ring-amber-200">
          Test mode (no SMS/email provider configured) — your code is{" "}
          <span className="font-mono text-sm font-bold tracking-widest">{testOtp}</span>
        </p>
      )}

      <form action={verifyAction} className="mt-6 space-y-4">
        <input type="hidden" name="email" value={email} />
        <div>
          <label className="block text-sm font-medium text-slate-700">Verification code</label>
          <input
            name="otp"
            type="text"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            autoFocus
            placeholder="123456"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-lg tracking-[0.5em] focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
        </div>

        {verifyState.error && (
          <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {verifyState.error}
          </p>
        )}

        <SubmitButton pendingText="Verifying…">Verify &amp; Continue</SubmitButton>
      </form>

      <form action={resendAction} className="mt-3 text-center">
        <input type="hidden" name="email" value={email} />
        {resendState.error && (
          <p className="mb-2 text-xs text-rose-600">{resendState.error}</p>
        )}
        <button
          type="submit"
          disabled={cooldown > 0}
          className="text-xs font-medium text-brand hover:underline disabled:cursor-not-allowed disabled:text-slate-400 disabled:no-underline"
        >
          {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend Code"}
        </button>
      </form>
    </div>
  );
}
