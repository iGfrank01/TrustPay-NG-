"use client";

import { useActionState } from "react";
import { updateMetaSetupAction, type MetaSetupState } from "@/app/actions/productlinks";
import { SubmitButton } from "@/components/SubmitButton";

const initialState: MetaSetupState = {};

export function MetaSetupForm({
  metaPageId,
  connected,
}: {
  metaPageId: string | null;
  connected: boolean;
}) {
  const [state, formAction] = useActionState(updateMetaSetupAction, initialState);

  return (
    <form action={formAction} className="space-y-3">
      <div>
        <label className="block text-xs font-medium text-slate-700">
          Facebook/Instagram Page ID
        </label>
        <input
          name="metaPageId"
          defaultValue={metaPageId ?? ""}
          placeholder="1234567890"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-700">Page Access Token</label>
        <input
          name="metaPageAccessToken"
          type="password"
          placeholder={connected ? "••••••••••••" : "Paste your Page Access Token"}
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </div>
      {state.error && <p className="text-xs text-rose-600">{state.error}</p>}
      {state.success && <p className="text-xs text-emerald-600">Saved.</p>}
      <SubmitButton pendingText="Saving…" variant="secondary">
        {connected ? "Update Connection" : "Connect Page"}
      </SubmitButton>
    </form>
  );
}
