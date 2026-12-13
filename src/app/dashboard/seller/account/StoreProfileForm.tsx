"use client";

import { useActionState } from "react";
import {
  updateStoreProfileAction,
  type StoreProfileState,
} from "@/app/actions/productlinks";
import { SubmitButton } from "@/components/SubmitButton";

const initialState: StoreProfileState = {};

export function StoreProfileForm({
  storeBio,
  storeLocation,
}: {
  storeBio: string | null;
  storeLocation: string | null;
}) {
  const [state, formAction] = useActionState(updateStoreProfileAction, initialState);

  return (
    <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
      <h2 className="text-sm font-semibold text-slate-900">Storefront Profile</h2>
      <p className="mt-1 text-sm text-slate-500">
        Shown on your public storefront page to help buyers trust you faster.
      </p>
      <form action={formAction} className="mt-4 space-y-3">
      <label className="block">
        <span className="text-xs font-medium text-slate-600">Storefront bio</span>
        <textarea
          name="storeBio"
          maxLength={160}
          rows={2}
          defaultValue={storeBio ?? ""}
          placeholder="e.g. Quality bags & accessories, shipped nationwide"
          className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </label>
      <label className="block">
        <span className="text-xs font-medium text-slate-600">Location</span>
        <input
          name="storeLocation"
          maxLength={80}
          defaultValue={storeLocation ?? ""}
          placeholder="e.g. Lekki Phase 1, Lagos"
          className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </label>
      {state.error && <p className="text-sm text-rose-600">{state.error}</p>}
      {state.success && (
        <p className="text-sm text-emerald-600">Storefront profile updated.</p>
      )}
      <SubmitButton pendingText="Saving…" variant="secondary">
        Save Storefront Profile
      </SubmitButton>
      </form>
    </section>
  );
}
