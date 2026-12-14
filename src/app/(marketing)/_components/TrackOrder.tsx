"use client";

import { useActionState } from "react";
import { Search } from "lucide-react";
import { trackOrderAction, type TrackOrderState } from "@/app/actions/track";
import { SubmitButton } from "@/components/SubmitButton";

const initial: TrackOrderState = {};

export function TrackOrder() {
  const [state, formAction] = useActionState(trackOrderAction, initial);

  return (
    <section className="bg-white py-16 sm:py-20">
      <div className="mx-auto max-w-2xl px-4 sm:px-6">
        <div className="text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 px-3 py-1 text-xs font-medium text-brand ring-1 ring-slate-200">
            <Search className="h-3.5 w-3.5" />
            Already paid?
          </span>
          <h2 className="mt-3 text-2xl font-bold tracking-tight text-slate-900">
            Track Your Escrow Order
          </h2>
          <p className="mt-2 text-sm text-slate-500">
            Enter your order reference (e.g. TRX-12345-NG) or the phone number you checked out with.
          </p>
        </div>

        <form action={formAction} className="mt-6 flex flex-col gap-3 sm:flex-row">
          <input
            name="query"
            type="text"
            required
            placeholder="TRX-12345-NG or 08012345678"
            className="flex-1 rounded-lg border border-slate-300 px-4 py-2.5 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
          <SubmitButton pendingText="Searching…" className="sm:w-auto sm:px-6">
            Track Order
          </SubmitButton>
        </form>

        {state.error && (
          <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-center text-sm text-rose-700">
            {state.error}
          </p>
        )}

        {state.sentToPhone && (
          <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-center text-sm text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
            We found more than one order on that number — we&apos;ve texted you
            a private link to each one.
          </p>
        )}
      </div>
    </section>
  );
}
