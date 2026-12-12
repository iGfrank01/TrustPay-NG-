"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Calculator } from "lucide-react";
import { calculateFees, type FeeConfig } from "@/lib/escrow";
import { formatNaira } from "@/lib/money";

export function FeeCalculator({ feeConfig }: { feeConfig: FeeConfig }) {
  const [itemAmount, setItemAmount] = useState("50000");
  const [deliveryFee, setDeliveryFee] = useState("2000");
  const [feePayer, setFeePayer] = useState<"SELLER" | "BUYER" | "SPLIT">(
    "BUYER"
  );

  const fees = useMemo(() => {
    const item = Number(itemAmount) || 0;
    const delivery = Number(deliveryFee) || 0;
    if (item <= 0) return null;
    return calculateFees(item, delivery, feePayer, feeConfig);
  }, [itemAmount, deliveryFee, feePayer, feeConfig]);

  return (
    <section id="calculator" className="bg-slate-50 py-16 sm:py-24">
      <div className="mx-auto max-w-4xl px-4 sm:px-6">
        <div className="text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-medium text-brand ring-1 ring-slate-200">
            <Calculator className="h-3.5 w-3.5" />
            Live calculator
          </span>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-900">
            See exactly what you&apos;ll pay or receive
          </h2>
          <p className="mt-2 text-sm text-slate-500">
            Our escrow fee is just {feeConfig.feePercent}% of the item price — try it below.
          </p>
        </div>

        <div className="mt-10 grid gap-8 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5 sm:p-8 lg:grid-cols-2">
          <div className="space-y-5">
            <div>
              <label className="block text-sm font-medium text-slate-700">
                Item price (₦)
              </label>
              <input
                type="number"
                min="0"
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
                type="number"
                min="0"
                value={deliveryFee}
                onChange={(e) => setDeliveryFee(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">
                Who pays the escrow fee?
              </label>
              <div className="mt-2 grid grid-cols-3 gap-2 text-sm">
                {(["BUYER", "SELLER", "SPLIT"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setFeePayer(option)}
                    className={`rounded-lg px-3 py-2 font-medium ring-1 ring-inset transition-colors ${
                      feePayer === option
                        ? "bg-brand text-white ring-brand"
                        : "bg-white text-slate-600 ring-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    {option === "BUYER"
                      ? "Buyer"
                      : option === "SELLER"
                        ? "Seller"
                        : "Split"}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 p-5">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
              Breakdown
            </p>
            {fees ? (
              <dl className="mt-3 space-y-2 text-sm">
                <div className="flex justify-between">
                  <dt className="text-slate-500">Escrow fee ({feeConfig.feePercent}%)</dt>
                  <dd className="text-slate-900">{formatNaira(fees.escrowFee)}</dd>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold text-slate-900">
                  <dt>Buyer pays</dt>
                  <dd>{formatNaira(fees.totalPaid)}</dd>
                </div>
                <div className="flex justify-between text-base font-semibold text-brand">
                  <dt>Seller receives</dt>
                  <dd>{formatNaira(fees.sellerPayout)}</dd>
                </div>
              </dl>
            ) : (
              <p className="mt-3 text-sm text-slate-400">
                Enter an item price to see the breakdown.
              </p>
            )}
            <Link
              href="/login"
              className="mt-6 block rounded-lg bg-brand px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-brand-dark"
            >
              Create this link
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
