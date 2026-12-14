"use client";

import { useActionState, useState } from "react";
import { markDispatchedAction, type DispatchState } from "@/app/actions/escrow";
import { SubmitButton } from "@/components/SubmitButton";

const initialState: DispatchState = {};

export function DispatchForm({ reference }: { reference: string }) {
  const [state, formAction] = useActionState(
    markDispatchedAction,
    initialState
  );
  const [hasFile, setHasFile] = useState(false);

  return (
    <form action={formAction} className="mt-3 flex flex-col gap-2">
      <p className="text-[11px] text-slate-500">
        Take a clear, live photo of the actual packaged item (showing the
        order reference if you can) — this photo is your main evidence if the
        buyer later opens a dispute. Blurry, dark, reused or screenshotted
        photos are rejected automatically.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input type="hidden" name="reference" value={reference} />
        <input
          type="file"
          name="proof"
          accept="image/*,video/mp4,video/quicktime"
          capture="environment"
          required
          onChange={(e) => setHasFile(Boolean(e.target.files?.[0]))}
          className="flex-1 text-xs text-slate-600"
        />
        <SubmitButton
          pendingText="Uploading…"
          variant="secondary"
          className="w-auto px-3 py-1.5 text-xs"
          disabled={!hasFile}
        >
          Mark Dispatched
        </SubmitButton>
      </div>
      {state.error && (
        <p className="text-xs text-rose-600">{state.error}</p>
      )}
    </form>
  );
}
