"use client";

import { useActionState, useRef, useState } from "react";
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
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  // The input actually submitted with the form, named "proof" — set from
  // whichever of the two pickers below the buyer last used.
  const proofInputRef = useRef<HTMLInputElement>(null);

  function selectProof(file: File | null) {
    setProofFile(file);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : null;
    });
    if (proofInputRef.current) {
      const dt = new DataTransfer();
      if (file) dt.items.add(file);
      proofInputRef.current.files = dt.files;
    }
  }

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="reference" value={reference} />

      <div>
        <span className="text-xs font-medium text-slate-600">
          Photo of the item you received (required)
        </span>
        <p className="mt-0.5 text-[11px] text-slate-500">
          Take a real, live photo of the item exactly as it arrived — this is
          your evidence if you need to dispute later. A false, reused or
          screenshotted photo can lose a dispute, and is rejected automatically.
        </p>

        {/* Hidden native pickers, triggered by the buttons below */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            selectProof(e.target.files?.[0] ?? null);
            e.target.value = "";
          }}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            selectProof(e.target.files?.[0] ?? null);
            e.target.value = "";
          }}
        />
        {/* The real, submitted "proof" field — synced via DataTransfer in selectProof() */}
        <input ref={proofInputRef} type="file" name="proof" className="hidden" />

        <div className="mt-1.5 flex gap-2">
          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            className="flex-1 rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200"
          >
            📷 Take Live Photo
          </button>
          <button
            type="button"
            onClick={() => galleryInputRef.current?.click()}
            className="flex-1 rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200"
          >
            🖼️ Choose from Gallery
          </button>
        </div>
      </div>
      {previewUrl && (
        <div className="relative inline-block">
          {/* eslint-disable-next-line @next/next/no-img-element -- transient client-side preview of a just-selected file */}
          <img
            src={previewUrl}
            alt="Item received"
            className="h-24 w-24 rounded-lg object-cover ring-1 ring-slate-200"
          />
          <button
            type="button"
            onClick={() => selectProof(null)}
            aria-label="Remove photo"
            className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-xs leading-none text-white shadow"
          >
            ×
          </button>
        </div>
      )}

      {state.error && <p className="text-sm text-rose-600">{state.error}</p>}

      <button
        type="button"
        disabled={!proofFile}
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
