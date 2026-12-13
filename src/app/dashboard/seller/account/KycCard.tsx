"use client";

import { useActionState, useState } from "react";
import { submitKycAction, type KycSubmitState } from "@/app/actions/kyc";
import { formatNaira } from "@/lib/money";

const initialState: KycSubmitState = {};

export interface KycCardProps {
  kycTier: number;
  kycStatus: string;
  kycIdType: string | null;
  kycRejectionReason: string | null;
  tier1Cap: number;
  tier2Cap: number;
  tier3Cap: number;
}

function capFor(tier: number, props: KycCardProps) {
  if (tier >= 3) return props.tier3Cap;
  if (tier === 2) return props.tier2Cap;
  return props.tier1Cap;
}

export default function KycCard(props: KycCardProps) {
  const { kycTier, kycStatus, kycRejectionReason } = props;
  const [state, formAction, pending] = useActionState(submitKycAction, initialState);
  const [idType, setIdType] = useState<"NIN" | "BVN" | "CAC">("NIN");

  const currentCap = capFor(kycTier, props);
  const nextTier = kycTier >= 3 ? null : kycTier === 2 ? 3 : 2;
  const nextCap = nextTier ? capFor(nextTier, props) : null;

  return (
    <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
      <h2 className="text-sm font-semibold text-slate-900">KYC Verification &amp; Limits</h2>

      <div className="mt-3 flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2.5">
        <span className="text-sm text-slate-600">Current tier</span>
        <span className="text-sm font-semibold text-slate-900">Tier {kycTier}</span>
      </div>
      <div className="mt-2 flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2.5">
        <span className="text-sm text-slate-600">Max order size</span>
        <span className="text-sm font-semibold text-slate-900">{formatNaira(currentCap)}</span>
      </div>

      {kycStatus === "PENDING" && (
        <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-800 ring-1 ring-inset ring-amber-600/20">
          Your Tier {nextTier} submission is pending review. We&apos;ll notify you once it&apos;s approved.
        </p>
      )}

      {kycStatus === "REJECTED" && kycRejectionReason && (
        <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2.5 text-sm text-rose-700 ring-1 ring-inset ring-rose-600/20">
          Your last submission was rejected: {kycRejectionReason}. You can resubmit below.
        </p>
      )}

      {kycTier >= 3 ? (
        <p className="mt-4 text-sm text-slate-500">
          You&apos;re fully verified at the highest tier. No further action needed.
        </p>
      ) : kycStatus !== "PENDING" ? (
        <form action={formAction} className="mt-4 space-y-3 border-t border-slate-100 pt-4">
          <p className="text-sm text-slate-600">
            Upgrade to Tier {nextTier} to unlock orders up to {nextCap !== null && formatNaira(nextCap)}.
          </p>

          <div className="flex gap-2">
            {nextTier === 2 ? (
              <>
                <TypeOption value="NIN" selected={idType} onSelect={setIdType} label="NIN" />
                <TypeOption value="BVN" selected={idType} onSelect={setIdType} label="BVN" />
              </>
            ) : (
              <TypeOption value="CAC" selected={idType} onSelect={setIdType} label="CAC Business Reg" />
            )}
          </div>
          <input type="hidden" name="idType" value={idType} />

          <label className="block">
            <span className="text-xs font-medium text-slate-600">{idType} Number</span>
            <input
              name="idNumber"
              required
              minLength={5}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
              placeholder={`Enter your ${idType} number`}
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-600">
              {idType === "CAC" ? "CAC Certificate" : "ID Document Photo"}
            </span>
            <input
              type="file"
              name="document"
              required
              accept="image/*"
              className="mt-1 w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-slate-700 hover:file:bg-slate-200"
            />
          </label>

          {state.error && <p className="text-sm text-rose-600">{state.error}</p>}
          {state.success && (
            <p className="text-sm text-emerald-700">Submitted! We&apos;ll review it shortly.</p>
          )}

          <button
            type="submit"
            disabled={pending}
            className="w-full rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-60"
          >
            {pending ? "Submitting…" : `Submit Tier ${nextTier} Verification`}
          </button>
        </form>
      ) : null}
    </section>
  );
}

function TypeOption({
  value,
  selected,
  onSelect,
  label,
}: {
  value: "NIN" | "BVN" | "CAC";
  selected: string;
  onSelect: (v: "NIN" | "BVN" | "CAC") => void;
  label: string;
}) {
  const active = selected === value;
  return (
    <button
      type="button"
      onClick={() => onSelect(value)}
      className={`rounded-lg px-3 py-1.5 text-xs font-semibold ring-1 ring-inset ${
        active
          ? "bg-brand text-white ring-brand"
          : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"
      }`}
    >
      {label}
    </button>
  );
}
