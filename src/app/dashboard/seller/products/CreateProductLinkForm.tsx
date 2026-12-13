"use client";

import { useActionState } from "react";
import { createProductLinkAction, type ProductLinkState } from "@/app/actions/productlinks";
import { SubmitButton } from "@/components/SubmitButton";

const initialState: ProductLinkState = {};

export function CreateProductLinkForm() {
  const [state, formAction, pending] = useActionState(createProductLinkAction, initialState);

  return (
    <form action={formAction} className="space-y-4">
      <div>
        <label className="block text-sm font-medium text-slate-700">Item name</label>
        <input
          name="title"
          required
          placeholder="Ankara Maxi Dress"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-700">Description</label>
        <textarea
          name="description"
          required
          rows={2}
          placeholder="Available in M, L, XL"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-sm font-medium text-slate-700">Price (₦)</label>
          <input
            name="itemAmount"
            type="number"
            min="1"
            step="0.01"
            required
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700">Delivery fee (₦)</label>
          <input
            name="deliveryFee"
            type="number"
            min="0"
            step="0.01"
            required
            defaultValue="0"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
        </div>
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-700">Who pays the escrow fee?</label>
        <select
          name="feePayer"
          defaultValue="BUYER"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        >
          <option value="BUYER">Buyer</option>
          <option value="SELLER">Seller (you)</option>
          <option value="SPLIT">Split 50/50</option>
        </select>
      </div>

      {state.error && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{state.error}</p>
      )}
      {state.success && !pending && (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          Product link created — see it below.
        </p>
      )}

      <SubmitButton pendingText="Creating link…">Create Product Link</SubmitButton>
    </form>
  );
}
