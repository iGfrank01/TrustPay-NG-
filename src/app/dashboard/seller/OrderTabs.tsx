"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { EscrowStatus } from "@prisma/client";
import { OrderCard, type OrderCardData } from "./OrderCard";

type TabKey = "action" | "awaiting" | "completed" | "all";

const ACTION_STATUSES: EscrowStatus[] = [
  "FUNDED",
  "DISPATCHED",
  "DISPUTED",
  "DELIVERED_PENDING",
];
const COMPLETED_STATUSES: EscrowStatus[] = ["COMPLETED", "REFUNDED", "CANCELLED"];

const ACTION_SUBLABEL: Partial<Record<EscrowStatus, string>> = {
  FUNDED: "Ready to Ship",
  DISPATCHED: "Confirm Delivery",
  DISPUTED: "Action Required",
  DELIVERED_PENDING: "Awaiting Buyer",
};

const TABS: { key: TabKey; label: string }[] = [
  { key: "action", label: "Action Needed" },
  { key: "awaiting", label: "Awaiting Payment" },
  { key: "completed", label: "Completed" },
  { key: "all", label: "All Orders" },
];

export function OrderTabs({
  orders,
  platformName,
}: {
  orders: OrderCardData[];
  platformName: string;
}) {
  const [tab, setTab] = useState<TabKey>("action");
  const [search, setSearch] = useState("");
  const router = useRouter();

  // Live refresh while the seller is on this screen, so a buyer's 1-tap
  // authorization (or any other status change) shows up without a manual reload.
  useEffect(() => {
    const id = setInterval(() => router.refresh(), 10_000);
    return () => clearInterval(id);
  }, [router]);

  const buckets = useMemo(
    () => ({
      action: orders.filter((o) => ACTION_STATUSES.includes(o.status)),
      awaiting: orders.filter((o) => o.status === "PENDING_PAYMENT"),
      completed: orders.filter((o) => COMPLETED_STATUSES.includes(o.status)),
      all: orders,
    }),
    [orders]
  );

  const query = search.trim().toLowerCase();
  const visible =
    tab === "all" && query
      ? buckets.all.filter(
          (o) =>
            o.reference.toLowerCase().includes(query) ||
            (o.buyerName ?? "").toLowerCase().includes(query)
        )
      : buckets[tab];

  return (
    <div>
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
              tab === t.key
                ? "bg-brand text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            {t.label}
            <span
              className={`rounded-full px-1.5 text-[10px] ${
                tab === t.key ? "bg-white/20" : "bg-slate-200 text-slate-500"
              }`}
            >
              {buckets[t.key].length}
            </span>
          </button>
        ))}
      </div>

      {tab === "all" && (
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by buyer name or TRX- reference"
          className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      )}

      <div className="mt-4 space-y-3">
        {visible.length === 0 && (
          <p className="text-sm text-slate-500">
            {orders.length === 0
              ? "No orders yet — create your first escrow link above."
              : "No orders here."}
          </p>
        )}
        {visible.map((order) => {
          const sublabel =
            order.status === "DISPATCHED" && order.buyerAuthorizedAt
              ? "Buyer Confirmed — Release Now"
              : ACTION_SUBLABEL[order.status];
          return (
            <div key={order.reference}>
              {tab === "action" && sublabel && (
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-amber-600">
                  {sublabel}
                </p>
              )}
              <OrderCard order={order} platformName={platformName} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
