"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import type { EscrowStatus } from "@prisma/client";
import { StatusBadge } from "@/components/StatusBadge";
import { WarningNotice } from "@/components/WarningNotice";
import { formatNaira } from "@/lib/money";
import { waLink, waShareLink } from "@/lib/whatsapp";
import { DISPUTE_REASON_LABEL, type DisputeReason } from "@/lib/status";
import { DisputeRoom, type DisputeMessageView } from "@/components/DisputeRoom";
import { DispatchForm } from "./DispatchForm";
import {
  claimAuthorizedReleaseAction,
  type ReleaseState,
} from "@/app/actions/escrow";
import { SubmitButton } from "@/components/SubmitButton";

export interface OrderCardData {
  reference: string;
  title: string;
  status: EscrowStatus;
  buyerName: string | null;
  buyerPhone: string | null;
  payoutFormatted: string;
  itemAmount: string;
  deliveryFee: string;
  totalPaid: string;
  dispatchProofUrl: string | null;
  createdAt: string;
  deliveredAt: string | null;
  completedAt: string | null;
  dispute: {
    reason: string;
    description: string;
    status: string;
    evidenceUrls: string[];
    messages: DisputeMessageView[];
  } | null;
  buyerAuthorizedAt: string | null;
  deliveryOtp: string | null;
}

const initialClaimState: ReleaseState = {};

function ClaimReleaseButton({
  reference,
  deliveryOtp,
}: {
  reference: string;
  deliveryOtp: string | null;
}) {
  const [state, action] = useActionState(
    claimAuthorizedReleaseAction,
    initialClaimState
  );
  return (
    <form action={action} className="space-y-1.5">
      <input type="hidden" name="reference" value={reference} />
      <div className="rounded-lg bg-emerald-50 px-3 py-2 text-center ring-1 ring-inset ring-emerald-600/20">
        <p className="text-xs font-medium text-emerald-700">
          Buyer Verified Handover Code
        </p>
        <p className="mt-0.5 text-lg font-bold tracking-widest text-emerald-800">
          {deliveryOtp ?? "✓"}
        </p>
      </div>
      {state.error && <p className="text-xs text-rose-600">{state.error}</p>}
      <SubmitButton
        pendingText="Releasing…"
        className="bg-emerald-600 py-2 text-xs hover:bg-emerald-700"
      >
        Release Funds Now
      </SubmitButton>
    </form>
  );
}

const DETAIL_STATUSES: EscrowStatus[] = [
  "DELIVERED_PENDING",
  "COMPLETED",
  "REFUNDED",
  "CANCELLED",
];

export function OrderCard({
  order,
  platformName,
}: {
  order: OrderCardData;
  platformName: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  const checkoutUrl = `${process.env.NEXT_PUBLIC_APP_URL ?? ""}/pay/${order.reference}`;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(checkoutUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-slate-900">{order.title}</p>
          <p className="text-xs text-slate-500">
            {order.buyerName || "No buyer yet"} · {order.reference}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <StatusBadge status={order.status} />
          <p className="mt-1 text-sm font-semibold text-slate-900">
            {order.status === "COMPLETED" ? "Paid out " : "You'll receive "}
            {order.payoutFormatted}
          </p>
        </div>
      </div>

      {order.status === "PENDING_PAYMENT" && (
        <div className="mt-3 space-y-1.5">
          <button
            type="button"
            onClick={handleCopy}
            className="w-full rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white hover:bg-brand-dark"
          >
            {copied ? "Copied!" : "Copy Checkout Link"}
          </button>
          <a
            href={waShareLink(
              `Pay securely for "${order.title}" (${formatNaira(order.totalPaid)}) via escrow: ${checkoutUrl}`
            )}
            target="_blank"
            rel="noreferrer"
            className="block text-center text-xs text-slate-500 underline"
          >
            Share on WhatsApp
          </a>
        </div>
      )}

      {order.status === "FUNDED" && (
        <div className="mt-3 space-y-1.5">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="w-full rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white hover:bg-brand-dark"
          >
            {expanded ? "Hide Dispatch Form" : "Mark Dispatched & Upload Proof"}
          </button>
          <WarningNotice>
            Only mark an order as dispatched after handing the item to a rider
            or courier. Marking an unshipped order as dispatched violates{" "}
            {platformName} policy and will result in automatic refund and
            account suspension.
          </WarningNotice>
          {expanded && <DispatchForm reference={order.reference} />}
        </div>
      )}

      {order.status === "DISPATCHED" && (
        <div className="mt-3 space-y-1.5">
          {order.buyerAuthorizedAt ? (
            <ClaimReleaseButton
              reference={order.reference}
              deliveryOtp={order.deliveryOtp}
            />
          ) : (
            <Link
              href={`/verify-delivery/${order.reference}`}
              className="block rounded-lg bg-emerald-600 px-3 py-2 text-center text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Enter Buyer OTP / Complete Handover
            </Link>
          )}
          <div className="flex items-center justify-center gap-3 text-xs">
            {order.dispatchProofUrl && (
              <a
                href={order.dispatchProofUrl}
                target="_blank"
                rel="noreferrer"
                className="text-slate-500 underline"
              >
                View Dispatch Proof
              </a>
            )}
            {order.buyerPhone && (
              <a
                href={waLink(
                  order.buyerPhone,
                  `Hi! Your order "${order.title}" (${order.reference}) has been dispatched. Please have your 4-digit ${platformName} code ready to give the rider on arrival. Track: ${checkoutUrl}`
                )}
                target="_blank"
                rel="noreferrer"
                className="text-emerald-700 underline"
              >
                Send WhatsApp Reminder
              </a>
            )}
          </div>
        </div>
      )}

      {order.status === "DISPUTED" && order.dispute && (
        <div className="mt-3 space-y-1.5">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="w-full rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700"
          >
            {expanded ? "Hide Dispute & Evidence" : "Manage Dispute & Evidence"}
          </button>
          {expanded && (
            <DisputeRoom
              reference={order.reference}
              viewerRole="SELLER"
              platformName={platformName}
              itemTitle={order.title}
              reasonLabel={
                DISPUTE_REASON_LABEL[order.dispute.reason as DisputeReason] ??
                order.dispute.reason
              }
              description={order.dispute.description}
              evidenceUrls={order.dispute.evidenceUrls}
              messages={order.dispute.messages}
              counterpartyName={order.buyerName || "Buyer"}
              counterpartyPhone={order.buyerPhone || ""}
            />
          )}
        </div>
      )}

      {DETAIL_STATUSES.includes(order.status) && (
        <div className="mt-3 space-y-1.5">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="w-full rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200"
          >
            {expanded ? "Hide Receipt & Timeline" : "View Receipt & Timeline"}
          </button>
          {order.status === "COMPLETED" && (
            <Link
              href={`/pay/${order.reference}`}
              className="block text-center text-xs text-emerald-700 underline"
            >
              View Official Receipt
            </Link>
          )}
          {expanded && (
            <div className="space-y-1.5 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              <div className="flex justify-between">
                <span>Item price</span>
                <span>{formatNaira(order.itemAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span>Delivery fee</span>
                <span>{formatNaira(order.deliveryFee)}</span>
              </div>
              <div className="flex justify-between font-medium text-slate-900">
                <span>Buyer paid</span>
                <span>{formatNaira(order.totalPaid)}</span>
              </div>
              <div className="flex justify-between">
                <span>Created</span>
                <span>{new Date(order.createdAt).toLocaleString("en-NG")}</span>
              </div>
              {order.deliveredAt && (
                <div className="flex justify-between">
                  <span>Delivered</span>
                  <span>{new Date(order.deliveredAt).toLocaleString("en-NG")}</span>
                </div>
              )}
              {order.completedAt && (
                <div className="flex justify-between">
                  <span>Completed</span>
                  <span>{new Date(order.completedAt).toLocaleString("en-NG")}</span>
                </div>
              )}
              {order.dispute && (
                <div className="mt-1 rounded bg-rose-50 p-2 text-rose-700">
                  <span className="font-medium">Dispute ({order.dispute.status}):</span>{" "}
                  {order.dispute.reason} — {order.dispute.description}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
