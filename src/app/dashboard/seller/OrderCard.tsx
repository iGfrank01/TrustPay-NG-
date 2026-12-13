"use client";

import { useState } from "react";
import Link from "next/link";
import type { EscrowStatus } from "@prisma/client";
import { StatusBadge } from "@/components/StatusBadge";
import { formatNaira } from "@/lib/money";
import { DispatchForm } from "./DispatchForm";

export interface OrderCardData {
  reference: string;
  title: string;
  status: EscrowStatus;
  itemAmount: string;
  deliveryFee: string;
  totalPaid: string;
  dispatchProofUrl: string | null;
  createdAt: string;
  deliveredAt: string | null;
  completedAt: string | null;
  dispute: { reason: string; description: string; status: string } | null;
}

const TERMINAL_STATUSES: EscrowStatus[] = [
  "DELIVERED_PENDING",
  "COMPLETED",
  "DISPUTED",
  "REFUNDED",
  "CANCELLED",
];

export function OrderCard({ order }: { order: OrderCardData }) {
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const checkoutUrl = `${process.env.NEXT_PUBLIC_APP_URL ?? ""}/pay/${order.reference}`;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(checkoutUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-slate-900">{order.title}</p>
          <p className="text-xs text-slate-500">{order.reference}</p>
        </div>
        <div className="text-right">
          <StatusBadge status={order.status} />
          <p className="mt-1 text-sm font-medium text-slate-900">
            {formatNaira(order.totalPaid)}
          </p>
        </div>
      </div>

      {order.status === "PENDING_PAYMENT" && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200"
          >
            {copied ? "Copied!" : "Copy Checkout Link"}
          </button>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(
              `Pay securely for "${order.title}" (${formatNaira(order.totalPaid)}) via escrow: ${checkoutUrl}`
            )}`}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg bg-emerald-50 px-3 py-2 text-center text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
          >
            Share on WhatsApp
          </a>
        </div>
      )}

      {order.status === "FUNDED" && (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => setDispatchOpen((v) => !v)}
            className="w-full rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white hover:bg-brand-dark"
          >
            {dispatchOpen ? "Hide Dispatch Form" : "Mark Dispatched & Upload Proof"}
          </button>
          {dispatchOpen && <DispatchForm reference={order.reference} />}
        </div>
      )}

      {order.status === "DISPATCHED" && (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <Link
            href={`/verify-delivery/${order.reference}`}
            className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-center text-xs font-semibold text-white hover:bg-emerald-700"
          >
            Enter Buyer OTP / Complete Handover
          </Link>
          {order.dispatchProofUrl && (
            <a
              href={order.dispatchProofUrl}
              target="_blank"
              rel="noreferrer"
              className="flex-1 rounded-lg bg-slate-100 px-3 py-2 text-center text-xs font-semibold text-slate-700 hover:bg-slate-200"
            >
              View Dispatch Proof
            </a>
          )}
        </div>
      )}

      {TERMINAL_STATUSES.includes(order.status) && (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => setDetailsOpen((v) => !v)}
            className="w-full rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200"
          >
            {detailsOpen ? "Hide Receipt & Timeline" : "View Receipt & Timeline"}
          </button>
          {detailsOpen && (
            <div className="mt-3 space-y-1.5 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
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
