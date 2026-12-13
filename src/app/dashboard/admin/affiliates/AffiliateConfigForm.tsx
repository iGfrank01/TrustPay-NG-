"use client";

import { useActionState } from "react";
import {
  updateAffiliateConfigAction,
  type AffiliateConfigState,
} from "@/app/actions/admin";
import { SubmitButton } from "@/components/SubmitButton";

const initial: AffiliateConfigState = {};

export function AffiliateConfigForm({
  referralsEnabled,
  referralBonusKobo,
  referralCommissionPercent,
}: {
  referralsEnabled: boolean;
  referralBonusKobo: number;
  referralCommissionPercent: number;
}) {
  const [state, action] = useActionState(updateAffiliateConfigAction, initial);

  return (
    <form action={action} className="space-y-4">
      <label className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
        <span className="text-slate-700">Affiliate program enabled</span>
        <input
          type="checkbox"
          name="referralsEnabled"
          defaultChecked={referralsEnabled}
          className="h-4 w-4 rounded border-slate-300 text-brand focus:ring-brand"
        />
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-xs font-medium text-slate-600">
            Signup / first-order bonus (₦, in kobo)
          </label>
          <input
            name="referralBonusKobo"
            type="number"
            defaultValue={referralBonusKobo}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">
            Ongoing commission (% of referred vendor&apos;s escrow fees)
          </label>
          <input
            name="referralCommissionPercent"
            type="number"
            step="0.1"
            defaultValue={referralCommissionPercent}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
        </div>
      </div>

      {state.error && <p className="text-sm text-rose-600">{state.error}</p>}
      {state.success && <p className="text-sm text-emerald-600">Saved.</p>}
      <SubmitButton pendingText="Saving…">Save Affiliate Settings</SubmitButton>
    </form>
  );
}
