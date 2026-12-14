"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { loginSellerAction, type LoginState } from "@/app/actions/auth";
import { SubmitButton } from "@/components/SubmitButton";
import { SignupOtpStep } from "@/components/SignupOtpStep";

const initialState: LoginState = {};

type Mode = "signin" | "signup";

export function LoginForm({
  allowNewSignups,
  signupOtpResendCooldownSeconds,
  platformName,
}: {
  allowNewSignups: boolean;
  signupOtpResendCooldownSeconds: number;
  platformName: string;
}) {
  const [state, formAction] = useActionState(loginSellerAction, initialState);
  const searchParams = useSearchParams();
  const ref = searchParams.get("ref");
  const [mode, setMode] = useState<Mode>(
    ref || searchParams.get("mode") === "signup" ? "signup" : "signin"
  );
  const [showPassword, setShowPassword] = useState(false);

  if (state.pendingVerification && state.email) {
    return (
      <SignupOtpStep
        email={state.email}
        initialTestOtp={state.testOtp}
        initialDeliveryError={state.deliveryError}
        resendCooldownSeconds={signupOtpResendCooldownSeconds}
      />
    );
  }

  return (
    <div>
      <div className="mt-6 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
        {(["signin", "signup"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={`rounded-lg py-2 text-sm font-semibold transition-colors ${
              mode === m
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            {m === "signin" ? "Sign In" : "Create Account"}
          </button>
        ))}
      </div>

      <div className="mt-5 text-center">
        <h1 className="text-lg font-semibold text-slate-900">
          {mode === "signin" ? "Welcome back" : "Create your seller account"}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {mode === "signin"
            ? "Sign in to manage your escrow links and payouts."
            : "Start selling with buyer-protected escrow links in minutes."}
        </p>
      </div>

      <form action={formAction} className="mt-6 space-y-4">
        {mode === "signup" && ref && <input type="hidden" name="ref" value={ref} />}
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

        <div>
          <label className="block text-sm font-medium text-slate-700">Password</label>
          <div className="relative mt-1">
            <input
              name="password"
              type={showPassword ? "text" : "password"}
              required
              minLength={8}
              placeholder="At least 8 characters"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 pr-10 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {mode === "signin" ? (
            <div className="mt-1.5 text-right">
              <Link href="/forgot-password" className="text-xs font-medium text-brand hover:underline">
                Forgot password?
              </Link>
            </div>
          ) : (
            <p className="mt-1 text-xs text-slate-400">
              Mix letters &amp; numbers for a stronger password.
            </p>
          )}
        </div>

        {mode === "signup" && (
          <>
            <div>
              <label className="block text-sm font-medium text-slate-700">Full name</label>
              <input
                name="fullName"
                type="text"
                required
                placeholder="Ada Okafor"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">
                Business name <span className="text-slate-400">(optional)</span>
              </label>
              <input
                name="businessName"
                type="text"
                placeholder="Ada's Closet"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">
                Nigerian phone number
              </label>
              <input
                name="phone"
                type="tel"
                required
                placeholder="08012345678"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
              />
            </div>
          </>
        )}

        {state.error && (
          <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {state.error}
          </p>
        )}

        {mode === "signup" && !allowNewSignups && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 ring-1 ring-amber-200">
            New sign-ups are temporarily closed. Please check back later.
          </p>
        )}

        <SubmitButton
          pendingText={mode === "signin" ? "Signing in…" : "Creating account…"}
          disabled={mode === "signup" && !allowNewSignups}
        >
          {mode === "signin" ? "Sign In to Dashboard" : "Create Seller Account"}
        </SubmitButton>

        {mode === "signup" && (
          <p className="text-center text-xs text-slate-400">
            By creating an account, you agree to {platformName}&apos;s{" "}
            <Link href="/terms" className="font-medium text-brand hover:underline">
              Terms of Service
            </Link>
            ,{" "}
            <Link href="/privacy" className="font-medium text-brand hover:underline">
              Privacy Policy
            </Link>
            , and{" "}
            <Link href="/escrow-policy" className="font-medium text-brand hover:underline">
              Escrow Policy
            </Link>
            .
          </p>
        )}
      </form>
    </div>
  );
}
