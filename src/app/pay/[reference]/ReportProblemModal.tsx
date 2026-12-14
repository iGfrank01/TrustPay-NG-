"use client";

import { useActionState, useEffect, useState } from "react";
import { raiseDisputeAction, type DisputeState } from "@/app/actions/escrow";
import { SubmitButton } from "@/components/SubmitButton";
import { DISPUTE_REASON_LABEL, DISPUTE_REASONS } from "@/lib/status";

const initialState: DisputeState = {};

export function ReportProblemModal({
  reference,
  platformName,
}: {
  reference: string;
  platformName: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction] = useActionState(raiseDisputeAction, initialState);

  useEffect(() => {
    if (state.success) setOpen(false);
  }, [state.success]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-rose-600 ring-1 ring-inset ring-rose-200 transition-colors hover:bg-rose-50"
      >
        Report a Problem / Open Dispute
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                Report a Problem
              </h2>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-slate-400 hover:text-slate-600"
                aria-label="Close"
              >
                ✕
              </button>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              This freezes the funds and brings in a {platformName} admin to
              review before anyone gets paid.
            </p>

            <form action={formAction} className="mt-4 space-y-4">
              <input type="hidden" name="reference" value={reference} />

              <div>
                <label className="block text-sm font-medium text-slate-700">
                  What&apos;s wrong?
                </label>
                <select
                  name="reason"
                  required
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
                >
                  {DISPUTE_REASONS.map((reason) => (
                    <option key={reason} value={reason}>
                      {DISPUTE_REASON_LABEL[reason]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Describe the issue
                </label>
                <textarea
                  name="description"
                  required
                  rows={3}
                  placeholder="What did you receive, and how does it differ from what was listed?"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Unboxing photos/videos{" "}
                  <span className="text-slate-400">(required, up to 5)</span>
                </label>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Take real, live photos of the item as you received it. A
                  false, reused or screenshotted photo can lose you the
                  dispute, and is rejected automatically.
                </p>
                <input
                  type="file"
                  name="evidence"
                  multiple
                  required
                  accept="image/*,video/mp4,video/quicktime"
                  capture="environment"
                  className="mt-1 block w-full text-xs text-slate-600"
                />
              </div>

              {state.error && (
                <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {state.error}
                </p>
              )}

              <SubmitButton pendingText="Submitting…">
                Submit Dispute
              </SubmitButton>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
