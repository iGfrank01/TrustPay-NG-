"use client";

import { useActionState } from "react";
import { loginSellerAction, type LoginState } from "@/app/actions/auth";
import { SubmitButton } from "@/components/SubmitButton";

const initialState: LoginState = {};

export function LoginForm() {
  const [state, formAction] = useActionState(loginSellerAction, initialState);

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
      <div>
        <label className="block text-sm font-medium text-slate-700">
          Password
        </label>
        <input
          name="password"
          type="password"
          required
          minLength={8}
          placeholder="At least 8 characters"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
        <p className="mt-1 text-xs text-slate-400">
          New here? This creates your account — just fill in the rest below too.
        </p>
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-700">
          Phone number
        </label>
        <input
          name="phone"
          type="tel"
          required
          placeholder="08012345678"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
        <p className="mt-1 text-xs text-slate-400">
          Only needed the first time you sign in.
        </p>
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-700">
          Full name
        </label>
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

      {state.error && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {state.error}
        </p>
      )}

      <SubmitButton pendingText="Signing in…">
        Continue to Dashboard
      </SubmitButton>
    </form>
  );
}
