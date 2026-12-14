"use client";

import { useActionState, useState } from "react";
import {
  buyerAuthorizeReleaseAction,
  type AuthorizeReceiptState,
} from "@/app/actions/escrow";
import { SubmitButton } from "@/components/SubmitButton";
import { WarningNotice } from "@/components/WarningNotice";

const initialState: AuthorizeReceiptState = {};

/**
 * Buyer side of the 1-tap handover handshake: a received-item photo is
 * required before the release button activates, then tapping it opens a
 * confirmation card showing the buyer's own 4-digit code — "Send Code to
 * Seller" is what actually submits the form (photo + authorization).
 */
export function BuyerHandoverCard({
  reference,
  deliveryOtp,
}: {
  reference: string;
  deliveryOtp: string | null;
}) {
  const [state, formAction] = useActionState(
    buyerAuthorizeReleaseAction,
    initialState
  );
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="reference" value={reference} />

      <label className="block">
        <span className="text-xs font-medium text-slate-600">
          Photo of the item you received (required)
        </span>
        <p className="mt-0.5 text-[11px] text-slate-500">
          Take a real, live photo of the item exactly as it arrived — this is
          your evidence if you need to dispute later. A false, reused or
          screenshotted photo can lose a dispute, and is rejected automatically.
        </p>
        <input
          type="file"
          name="proof"
          accept="image/*"
          capture="environment"
          required
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            setPreviewUrl(file ? URL.createObjectURL(file) : null);
          }}
          className="mt-1 w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-slate-700 hover:file:bg-slate-200"
        />
      </label>
      {previewUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- transient client-side preview of a just-selected file
        <img
          src={previewUrl}
          alt="Item received"
          className="h-24 w-24 rounded-lg object-cover ring-1 ring-slate-200"
        />
      )}

      {state.error && <p className="text-sm text-rose-600">{state.error}</p>}

      <button
        type="button"
        disabled={!previewUrl}
        onClick={() => setConfirming(true)}
        className="w-full rounded-lg bg-brand px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50"
      >
        I Have Received My Item — Release Funds
      </button>

      <WarningNotice>
        Warning: Only confirm delivery after inspecting your item. Once
        confirmed, funds are permanently released to the seller and this
        action CANNOT be undone.
      </WarningNotice>

      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl">
            <p className="text-sm text-slate-500">Your handover code</p>
            <p className="mt-2 text-4xl font-bold tracking-widest text-emerald-700">
              {deliveryOtp ?? "----"}
            </p>
            <p className="mt-3 text-xs text-slate-500">
              Sending this to the seller confirms you inspected the item and
              permanently authorizes release of your payment.
            </p>
            <SubmitButton pendingText="Sending…" className="mt-4">
              Send Code to Seller ✓
            </SubmitButton>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="mt-2 w-full text-center text-xs text-slate-500 underline"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </form>
  );
}
