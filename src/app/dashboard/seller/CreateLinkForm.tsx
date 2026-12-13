"use client";

import { useActionState, useMemo, useState } from "react";
import {
  createEscrowLinkAction,
  type CreateLinkState,
} from "@/app/actions/escrow";
import { SubmitButton } from "@/components/SubmitButton";
import { calculateFees, DEPOSIT_PERCENT_OPTIONS, type FeeConfig } from "@/lib/escrow";
import { formatNaira } from "@/lib/money";

const initialState: CreateLinkState = {};

export function CreateLinkForm({
  feeConfig,
  allowDepositMode,
  defaultDepositPercent,
}: {
  feeConfig: FeeConfig;
  allowDepositMode: boolean;
  defaultDepositPercent: number;
}) {
  const [state, formAction] = useActionState(
    createEscrowLinkAction,
    initialState
  );
  const [title, setTitle] = useState("");
  const [itemAmount, setItemAmount] = useState("");
  const [deliveryFee, setDeliveryFee] = useState("");
  const [feePayer, setFeePayer] = useState<"SELLER" | "BUYER" | "SPLIT">(
    "BUYER"
  );
  const [paymentMode, setPaymentMode] = useState<"FULL" | "DEPOSIT">("FULL");
  const closestDefault = DEPOSIT_PERCENT_OPTIONS.reduce((a, b) =>
    Math.abs(b - defaultDepositPercent) < Math.abs(a - defaultDepositPercent) ? b : a
  );
  const [depositPercent, setDepositPercent] = useState<number>(closestDefault);
  const [copied, setCopied] = useState(false);

  const preview = useMemo(() => {
    const item = Number(itemAmount);
    const delivery = Number(deliveryFee) || 0;
    if (!item || item <= 0) return null;
    const feeBase =
      paymentMode === "DEPOSIT" ? Math.round(item * (depositPercent / 100) * 100) / 100 : item;
    const fees = calculateFees(feeBase, delivery, feePayer, feeConfig);
    const balanceOnDelivery =
      paymentMode === "DEPOSIT" ? Math.round((item - feeBase) * 100) / 100 : null;
    return { ...fees, balanceOnDelivery };
  }, [itemAmount, deliveryFee, feePayer, feeConfig, paymentMode, depositPercent]);

  const shareUrl = state.reference
    ? `${process.env.NEXT_PUBLIC_APP_URL ?? ""}/pay/${state.reference}`
    : null;

  const handleCopy = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleShare = async () => {
    if (!shareUrl) return;
    const amountText = preview ? ` (${formatNaira(preview.totalPaid)})` : "";
    const shareData = {
      title: `${title || "Item"} — Secure Escrow Payment`,
      text: `Pay safely for ${title || "this item"}${amountText} via TrustPay NG Escrow:`,
      url: shareUrl,
    };
    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch {
        // user cancelled — fall through to clipboard fallback below
      }
    }
    await handleCopy();
  };

  if (shareUrl) {
    return (
      <div className="rounded-xl bg-emerald-50 p-4 ring-1 ring-emerald-600/20">
        <p className="text-sm font-medium text-emerald-800">
          Link created — share it on WhatsApp or Instagram:
        </p>
        <input
          readOnly
          value={shareUrl}
          className="mt-2 w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-700"
        />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="rounded-lg bg-white px-3 py-2 text-sm font-medium text-emerald-700 ring-1 ring-inset ring-emerald-300 hover:bg-emerald-100"
          >
            {copied ? "Copied!" : "Copy"}
          </button>
          <button
            type="button"
            onClick={handleShare}
            className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700"
          >
            Share
          </button>
        </div>
        {/* Full reload, not client nav: resets this form's useActionState result. */}
        <a href="/dashboard/seller" className="mt-3 inline-block text-sm text-emerald-700 underline">
          Create another link
        </a>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      <div>
        <label className="block text-sm font-medium text-slate-700">
          Item name
        </label>
        <input
          name="title"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="iPhone 13 Pro, 128GB"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-700">
          Condition / specs
        </label>
        <textarea
          name="description"
          required
          rows={2}
          placeholder="Used, excellent condition, comes with charger"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-sm font-medium text-slate-700">
            Price (₦)
          </label>
          <input
            name="itemAmount"
            type="number"
            min="1"
            step="0.01"
            required
            value={itemAmount}
            onChange={(e) => setItemAmount(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700">
            Delivery fee (₦)
          </label>
          <input
            name="deliveryFee"
            type="number"
            min="0"
            step="0.01"
            required
            value={deliveryFee}
            onChange={(e) => setDeliveryFee(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
        </div>
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-700">
          Who pays the escrow fee?
        </label>
        <select
          name="feePayer"
          value={feePayer}
          onChange={(e) => setFeePayer(e.target.value as typeof feePayer)}
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        >
          <option value="BUYER">Buyer</option>
          <option value="SELLER">Seller (you)</option>
          <option value="SPLIT">Split 50/50</option>
        </select>
      </div>

      {allowDepositMode && (
        <div>
          <label className="block text-sm font-medium text-slate-700">
            Payment mode
          </label>
          <div className="mt-1 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setPaymentMode("FULL")}
              className={`rounded-lg px-3 py-2 text-sm font-semibold ring-1 ring-inset ${
                paymentMode === "FULL"
                  ? "bg-brand text-white ring-brand"
                  : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"
              }`}
            >
              Full Escrow (100%)
            </button>
            <button
              type="button"
              onClick={() => setPaymentMode("DEPOSIT")}
              className={`rounded-lg px-3 py-2 text-sm font-semibold ring-1 ring-inset ${
                paymentMode === "DEPOSIT"
                  ? "bg-brand text-white ring-brand"
                  : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"
              }`}
            >
              Commitment Deposit
            </button>
          </div>

          {paymentMode === "DEPOSIT" && (
            <div className="mt-2 flex gap-2">
              {DEPOSIT_PERCENT_OPTIONS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setDepositPercent(pct)}
                  className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-semibold ring-1 ring-inset ${
                    depositPercent === pct
                      ? "bg-brand text-white ring-brand"
                      : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <input type="hidden" name="paymentMode" value={paymentMode} />
      {paymentMode === "DEPOSIT" && (
        <input type="hidden" name="depositPercent" value={depositPercent} />
      )}

      {preview && (
        <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600 ring-1 ring-slate-200">
          <div className="flex justify-between">
            <span>Escrow fee ({feeConfig.feePercent}%)</span>
            <span>{formatNaira(preview.escrowFee)}</span>
          </div>
          <div className="flex justify-between font-medium text-slate-900">
            <span>{paymentMode === "DEPOSIT" ? "Buyer pays now (deposit)" : "Buyer pays"}</span>
            <span>{formatNaira(preview.totalPaid)}</span>
          </div>
          {preview.balanceOnDelivery !== null && (
            <div className="flex justify-between font-medium text-amber-700">
              <span>Balance payable to you on delivery</span>
              <span>{formatNaira(preview.balanceOnDelivery)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>You receive on release</span>
            <span>{formatNaira(preview.sellerPayout)}</span>
          </div>
        </div>
      )}

      {state.error && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {state.error}
        </p>
      )}

      <SubmitButton pendingText="Creating link…">
        Create Escrow Link
      </SubmitButton>
    </form>
  );
}
