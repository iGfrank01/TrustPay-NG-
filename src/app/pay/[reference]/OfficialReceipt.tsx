"use client";

import { useState } from "react";
import { formatNaira } from "@/lib/money";

function Row({
  label,
  value,
  bold,
}: {
  label: string;
  value: string;
  bold?: boolean;
}) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-slate-500">{label}</dt>
      <dd className={bold ? "font-semibold text-slate-900" : "text-slate-900"}>
        {value}
      </dd>
    </div>
  );
}

export function OfficialReceipt({
  reference,
  title,
  sellerName,
  buyerName,
  totalPaid,
  escrowFee,
  payout,
  completedAt,
  platformName,
  receiptUrl,
}: {
  reference: string;
  title: string;
  sellerName: string;
  buyerName: string;
  totalPaid: string;
  escrowFee: string;
  payout: string;
  completedAt: string | null;
  platformName: string;
  receiptUrl: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(receiptUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 print:border-slate-300 print:bg-white">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-emerald-800">
          ✓ Verified {platformName} Receipt
        </p>
      </div>

      <dl className="mt-3 space-y-1.5 border-t border-emerald-100 pt-3 text-xs">
        <Row label="Reference" value={reference} />
        <Row label="Item" value={title} />
        <Row label="Seller" value={sellerName} />
        <Row label="Buyer" value={buyerName} />
        <Row label="Gross Amount" value={formatNaira(totalPaid)} />
        <Row label="Escrow Fee" value={formatNaira(escrowFee)} />
        <Row label="Net Released" value={formatNaira(payout)} bold />
        <Row
          label="Completed"
          value={completedAt ? new Date(completedAt).toLocaleString("en-NG") : "—"}
        />
      </dl>

      <div className="mt-4 grid grid-cols-2 gap-2 print:hidden">
        <button
          type="button"
          onClick={handleCopy}
          className="rounded-lg bg-white px-3 py-2 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-300 hover:bg-emerald-50"
        >
          {copied ? "Copied!" : "Copy Official Receipt Link"}
        </button>
        <button
          type="button"
          onClick={() => window.print()}
          className="rounded-lg bg-white px-3 py-2 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-300 hover:bg-emerald-50"
        >
          Save / Print Receipt
        </button>
      </div>
    </div>
  );
}
