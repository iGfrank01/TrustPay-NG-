"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { TransactionRow, type TransactionView } from "../TransactionRow";

export function TransactionsList({ transactions }: { transactions: TransactionView[] }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("ALL");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return transactions.filter((t) => {
      if (status !== "ALL" && t.status !== status) return false;
      if (!q) return true;
      return (
        t.reference.toLowerCase().includes(q) ||
        t.title.toLowerCase().includes(q) ||
        t.sellerName.toLowerCase().includes(q) ||
        (t.buyerName ?? "").toLowerCase().includes(q)
      );
    });
  }, [transactions, query, status]);

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by reference, title, seller or buyer…"
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm shadow-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
        </div>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm shadow-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        >
          <option value="ALL">All statuses</option>
          <option value="PENDING_PAYMENT">Pending Payment</option>
          <option value="FUNDED">Funded</option>
          <option value="DISPATCHED">Dispatched</option>
          <option value="DELIVERED_PENDING">Delivered (Pending)</option>
          <option value="COMPLETED">Released</option>
          <option value="DISPUTED">Disputed</option>
          <option value="REFUNDED">Refunded</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
      </div>
      <div className="mt-4 space-y-3">
        {filtered.length === 0 && (
          <p className="text-sm text-slate-500">No matching transactions.</p>
        )}
        {filtered.map((t) => (
          <TransactionRow key={t.id} order={t} />
        ))}
      </div>
    </div>
  );
}
