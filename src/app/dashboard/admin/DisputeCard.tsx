"use client";

import { useActionState, useState } from "react";
import {
  resolveDisputeForSellerAction,
  resolveDisputeReleaseToSellerAction,
  resolveDisputeForBuyerAction,
  type ResolveDisputeState,
} from "@/app/actions/admin";
import { SubmitButton } from "@/components/SubmitButton";
import { formatNaira } from "@/lib/money";

const initialState: ResolveDisputeState = {};

const REASON_LABEL: Record<string, string> = {
  DAMAGED: "Item damaged",
  WRONG_ITEM: "Wrong item",
  OTHER: "Other",
};

interface DisputeCardProps {
  reference: string;
  title: string;
  itemAmount: string;
  deliveryFee: string;
  sellerName: string;
  dispatchProofUrl: string | null;
  buyerBankName: string | null;
  buyerAccountNumber: string | null;
  buyerAccountName: string | null;
  dispute: {
    reason: string;
    description: string;
    evidenceUrls: string[];
  };
}

export function DisputeCard({
  reference,
  title,
  itemAmount,
  deliveryFee,
  sellerName,
  dispatchProofUrl,
  buyerBankName,
  buyerAccountNumber,
  buyerAccountName,
  dispute,
}: DisputeCardProps) {
  const [sellerState, sellerAction] = useActionState(
    resolveDisputeForSellerAction,
    initialState
  );
  const [releaseState, releaseAction] = useActionState(
    resolveDisputeReleaseToSellerAction,
    initialState
  );
  const [buyerState, buyerAction] = useActionState(
    resolveDisputeForBuyerAction,
    initialState
  );
  const [notes, setNotes] = useState("");

  const resolved = sellerState.success || releaseState.success || buyerState.success;
  if (resolved) {
    return (
      <div className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-700 ring-1 ring-emerald-600/20">
        {title} ({reference}) — resolved.
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-900/5">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm font-semibold text-slate-900">{title}</p>
          <p className="text-xs text-slate-500">
            {reference} · sold by {sellerName}
          </p>
        </div>
        <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 ring-1 ring-rose-600/20">
          {REASON_LABEL[dispute.reason] ?? dispute.reason}
        </span>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
            Seller&apos;s dispatch proof
          </p>
          {dispatchProofUrl ? (
            <a
              href={dispatchProofUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-1 block text-sm text-brand underline"
            >
              View dispatch proof
            </a>
          ) : (
            <p className="mt-1 text-sm text-slate-400">None attached</p>
          )}
        </div>
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
            Buyer&apos;s evidence
          </p>
          {dispute.evidenceUrls.length > 0 ? (
            <ul className="mt-1 space-y-1">
              {dispute.evidenceUrls.map((url) => (
                <li key={url}>
                  <a
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm text-brand underline"
                  >
                    View evidence
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-slate-400">None attached</p>
          )}
        </div>
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
            Buyer&apos;s refund bank
          </p>
          {buyerAccountNumber ? (
            <div className="mt-1 text-sm text-slate-600">
              <p>{buyerBankName}</p>
              <p className="font-mono text-xs">{buyerAccountNumber}</p>
              <p className="text-xs text-slate-400">{buyerAccountName}</p>
            </div>
          ) : (
            <p className="mt-1 text-sm text-slate-400">Not on file</p>
          )}
        </div>
      </div>

      <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
        {dispute.description}
      </p>

      <div className="mt-4">
        <label className="block text-sm font-medium text-slate-700">
          Admin notes
        </label>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          placeholder="What did you find comparing both pieces of evidence?"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </div>

      {(sellerState.error || releaseState.error || buyerState.error) && (
        <p className="mt-2 text-sm text-rose-600">
          {sellerState.error || releaseState.error || buyerState.error}
        </p>
      )}

      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <form action={releaseAction}>
          <input type="hidden" name="reference" value={reference} />
          <input type="hidden" name="adminNotes" value={notes} />
          <SubmitButton pendingText="Resolving…">
            Release to Seller
            <span className="block text-xs font-normal text-white/80">
              Dispute unfounded — full payout, same as a buyer confirmation
            </span>
          </SubmitButton>
        </form>
        <form action={sellerAction}>
          <input type="hidden" name="reference" value={reference} />
          <input type="hidden" name="adminNotes" value={notes} />
          <SubmitButton pendingText="Resolving…" variant="secondary">
            PoD Protection
            <span className="block text-xs font-normal text-slate-400">
              Seller keeps {formatNaira(deliveryFee)} delivery fee, buyer
              refunded {formatNaira(itemAmount)}
            </span>
          </SubmitButton>
        </form>
        <form action={buyerAction}>
          <input type="hidden" name="reference" value={reference} />
          <input type="hidden" name="adminNotes" value={notes} />
          <SubmitButton pendingText="Resolving…" variant="secondary">
            Refund Buyer
            <span className="block text-xs font-normal text-slate-400">
              Full refund — seller receives nothing
            </span>
          </SubmitButton>
        </form>
      </div>
    </div>
  );
}
