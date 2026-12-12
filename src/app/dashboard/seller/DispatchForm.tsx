"use client";

import { useActionState } from "react";
import { markDispatchedAction, type DispatchState } from "@/app/actions/escrow";
import { SubmitButton } from "@/components/SubmitButton";

const initialState: DispatchState = {};

export function DispatchForm({ reference }: { reference: string }) {
  const [state, formAction] = useActionState(
    markDispatchedAction,
    initialState
  );

  return (
    <form action={formAction} className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
      <input type="hidden" name="reference" value={reference} />
      <input
        type="file"
        name="proof"
        accept="image/*,video/mp4,video/quicktime"
        required
        className="flex-1 text-xs text-slate-600"
      />
      <SubmitButton
        pendingText="Uploading…"
        variant="secondary"
        className="w-auto px-3 py-1.5 text-xs"
      >
        Mark Dispatched
      </SubmitButton>
      {state.error && (
        <p className="text-xs text-rose-600">{state.error}</p>
      )}
    </form>
  );
}
