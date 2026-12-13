"use client";

import { useActionState, useState } from "react";
import {
  approveKycAction,
  rejectKycAction,
  setSellerKycTierAction,
  type KycReviewState,
  type UserActionState,
} from "@/app/actions/admin";
import { SubmitButton } from "@/components/SubmitButton";

const initialReview: KycReviewState = {};
const initialTier: UserActionState = {};

export interface KycReviewProps {
  userId: string;
  kycTier: number;
  kycStatus: string;
  kycIdType: string | null;
  kycIdNumber: string | null;
  kycDocumentUrl: string | null;
  kycSubmittedAt: string | null;
}

export default function KycReviewCard({
  userId,
  kycTier,
  kycStatus,
  kycIdType,
  kycIdNumber,
  kycDocumentUrl,
  kycSubmittedAt,
}: KycReviewProps) {
  const [rejectOpen, setRejectOpen] = useState(false);
  const [approveState, approveAction] = useActionState(approveKycAction, initialReview);
  const [rejectState, rejectAction] = useActionState(rejectKycAction, initialReview);
  const [tierState, tierAction] = useActionState(setSellerKycTierAction, initialTier);

  return (
    <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5 sm:p-5">
      <h2 className="text-sm font-semibold text-slate-900">KYC Review</h2>

      {kycStatus === "PENDING" ? (
        <div className="mt-3 space-y-2 rounded-xl bg-amber-50 p-3 ring-1 ring-amber-200">
          <p className="text-xs text-amber-800">
            <span className="font-semibold">{kycIdType}</span>: {kycIdNumber}
          </p>
          {kycDocumentUrl && (
            <a
              href={kycDocumentUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-block text-xs font-semibold text-brand hover:underline"
            >
              View submitted document →
            </a>
          )}
          <p className="text-[11px] text-amber-700">
            Submitted {kycSubmittedAt ? new Date(kycSubmittedAt).toLocaleString("en-NG") : "—"}
          </p>

          <div className="flex gap-2 pt-1">
            <form action={approveAction}>
              <input type="hidden" name="userId" value={userId} />
              <SubmitButton
                pendingText="Approving…"
                className="w-auto bg-emerald-600 px-3 py-1.5 text-xs text-white hover:bg-emerald-700"
              >
                Approve
              </SubmitButton>
            </form>
            <button
              type="button"
              onClick={() => setRejectOpen((v) => !v)}
              className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-600 ring-1 ring-inset ring-rose-200 hover:bg-rose-100"
            >
              Reject
            </button>
          </div>

          {approveState.error && (
            <p className="text-xs text-rose-600">{approveState.error}</p>
          )}

          {rejectOpen && (
            <form action={rejectAction} className="mt-2 flex items-center gap-2">
              <input type="hidden" name="userId" value={userId} />
              <input
                name="reason"
                required
                placeholder="Reason shown to the seller"
                className="flex-1 rounded-lg border border-rose-200 bg-white px-2 py-1.5 text-xs"
              />
              <SubmitButton
                pendingText="Rejecting…"
                className="w-auto bg-rose-600 px-3 py-1.5 text-xs text-white hover:bg-rose-700"
              >
                Confirm
              </SubmitButton>
            </form>
          )}
          {rejectState.error && <p className="text-xs text-rose-600">{rejectState.error}</p>}
        </div>
      ) : (
        <p className="mt-2 text-xs text-slate-500">
          No pending KYC submission{kycIdType ? ` (last: ${kycIdType})` : ""}.
        </p>
      )}

      <form action={tierAction} className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3">
        <input type="hidden" name="userId" value={userId} />
        <label className="text-xs font-medium text-slate-600">Set Tier Directly</label>
        <select
          name="kycTier"
          defaultValue={kycTier}
          className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
        >
          <option value={1}>Tier 1</option>
          <option value={2}>Tier 2</option>
          <option value={3}>Tier 3</option>
        </select>
        <SubmitButton pendingText="Saving…" className="w-auto px-3 py-1.5 text-xs">
          Save
        </SubmitButton>
      </form>
      {tierState.error && <p className="mt-1 text-xs text-rose-600">{tierState.error}</p>}
    </section>
  );
}
