"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Search, BadgeCheck, ShieldOff, Percent } from "lucide-react";
import { formatNaira } from "@/lib/money";

export interface UserListItem {
  id: string;
  fullName: string;
  businessName: string | null;
  email: string;
  phone: string;
  role: string;
  walletBalance: string;
  isSuspended: boolean;
  isVerifiedVendor: boolean;
  customFeePercent: number | null;
  orderCount: number;
  disputeCount: number;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (parts[0]?.[0] ?? "").concat(parts[1]?.[0] ?? "").toUpperCase() || "?";
}

export function UsersList({ users }: { users: UserListItem[] }) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.fullName.toLowerCase().includes(q) ||
        (u.businessName ?? "").toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.phone.includes(q)
    );
  }, [users, query]);

  return (
    <div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name, business, email or phone…"
          className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm shadow-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </div>

      <div className="mt-4 space-y-2.5">
        {filtered.length === 0 && (
          <p className="text-sm text-slate-500">No matching users.</p>
        )}
        {filtered.map((u) => (
          <Link
            key={u.id}
            href={`/dashboard/admin/users/${u.id}`}
            className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5 transition-colors hover:bg-slate-50"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
              {initials(u.businessName || u.fullName)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="truncate text-sm font-semibold text-slate-900">
                  {u.businessName || u.fullName}
                </p>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  {u.role}
                </span>
                {u.isVerifiedVendor && (
                  <BadgeCheck className="h-3.5 w-3.5 text-emerald-600" />
                )}
                {u.isSuspended && <ShieldOff className="h-3.5 w-3.5 text-rose-600" />}
                {u.customFeePercent != null && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600">
                    <Percent className="h-2.5 w-2.5" />
                    {u.customFeePercent}%
                  </span>
                )}
              </div>
              <p className="truncate text-xs text-slate-500">
                {u.email} · {u.orderCount} order{u.orderCount === 1 ? "" : "s"} ·{" "}
                {u.disputeCount} dispute{u.disputeCount === 1 ? "" : "s"}
              </p>
            </div>
            <p className="shrink-0 text-sm font-bold text-slate-900">
              {formatNaira(u.walletBalance)}
            </p>
          </Link>
        ))}
      </div>
    </div>
  );
}
