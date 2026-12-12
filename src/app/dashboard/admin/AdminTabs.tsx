"use client";

import { useMemo, useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Inbox,
  Users as UsersIcon,
  Receipt,
  SlidersHorizontal,
  ScrollText,
  TrendingUp,
  Wallet,
  Lock,
  AlertTriangle,
  Search,
} from "lucide-react";
import { formatNaira } from "@/lib/money";
import { DisputeCard } from "./DisputeCard";
import { PayoutRequestCard } from "./PayoutRequestCard";
import { UserRow, type UserView } from "./UserRow";
import { TransactionRow, type TransactionView } from "./TransactionRow";
import { ConfigForm, type ConfigView } from "./ConfigForm";

interface DisputedOrderView {
  reference: string;
  title: string;
  itemAmount: string;
  deliveryFee: string;
  sellerName: string;
  dispatchProofUrl: string | null;
  dispute: { reason: string; description: string; evidenceUrls: string[] };
}

interface PayoutView {
  id: string;
  reference: string;
  amount: string;
  sellerName: string;
  reason: string | null;
  createdAt: string;
  paidAt?: string | null;
}

interface AuditLogView {
  id: string;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId: string | null;
  previousValue: unknown;
  newValue: unknown;
  notes: string | null;
  createdAt: string;
}

const TABS = [
  "Action Queue",
  "Users & Controls",
  "All Transactions",
  "Platform & Fee Config",
  "Audit Log",
] as const;
type Tab = (typeof TABS)[number];

const TAB_ICON: Record<Tab, LucideIcon> = {
  "Action Queue": Inbox,
  "Users & Controls": UsersIcon,
  "All Transactions": Receipt,
  "Platform & Fee Config": SlidersHorizontal,
  "Audit Log": ScrollText,
};

const KPI_COLOR = {
  indigo: "bg-indigo-50 text-indigo-600",
  emerald: "bg-emerald-50 text-emerald-600",
  amber: "bg-amber-50 text-amber-600",
  blue: "bg-blue-50 text-blue-600",
  rose: "bg-rose-50 text-rose-600",
} as const;

function Kpi({
  label,
  value,
  icon: Icon,
  color,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  color: keyof typeof KPI_COLOR;
}) {
  return (
    <div className="rounded-xl bg-white p-3.5 shadow-sm ring-1 ring-slate-900/5 sm:p-4">
      <div className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${KPI_COLOR[color]}`}>
        <Icon className="h-4 w-4" />
      </div>
      <p className="mt-2 truncate text-[11px] font-medium uppercase tracking-wide text-slate-400">
        {label}
      </p>
      <p className="mt-0.5 truncate text-lg font-bold text-slate-900 sm:text-xl">
        {value}
      </p>
    </div>
  );
}

export function AdminTabs({
  kpis,
  disputedOrders,
  pendingPayouts,
  paidPayouts,
  users,
  transactions,
  config,
  auditLogs,
}: {
  kpis: {
    gmv: number;
    netRevenue: number;
    activeEscrow: number;
    sellerCount: number;
    buyerCount: number;
    disputeRate: number;
  };
  disputedOrders: DisputedOrderView[];
  pendingPayouts: PayoutView[];
  paidPayouts: PayoutView[];
  users: UserView[];
  transactions: TransactionView[];
  config: ConfigView;
  auditLogs: AuditLogView[];
}) {
  const [tab, setTab] = useState<Tab>("Action Queue");
  const [userQuery, setUserQuery] = useState("");
  const [txQuery, setTxQuery] = useState("");
  const [txStatus, setTxStatus] = useState("ALL");

  const filteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.fullName.toLowerCase().includes(q) ||
        (u.businessName ?? "").toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.phone.includes(q)
    );
  }, [users, userQuery]);

  const filteredTransactions = useMemo(() => {
    const q = txQuery.trim().toLowerCase();
    return transactions.filter((t) => {
      if (txStatus !== "ALL" && t.status !== txStatus) return false;
      if (!q) return true;
      return (
        t.reference.toLowerCase().includes(q) ||
        t.title.toLowerCase().includes(q) ||
        t.sellerName.toLowerCase().includes(q) ||
        (t.buyerName ?? "").toLowerCase().includes(q)
      );
    });
  }, [transactions, txQuery, txStatus]);

  const tabCount: Partial<Record<Tab, number>> = {
    "Action Queue": disputedOrders.length + pendingPayouts.length,
    "Users & Controls": users.length,
  };

  return (
    <div>
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-5">
        <Kpi label="Total GMV Processed" value={formatNaira(kpis.gmv)} icon={TrendingUp} color="indigo" />
        <Kpi label="Net Platform Revenue" value={formatNaira(kpis.netRevenue)} icon={Wallet} color="emerald" />
        <Kpi label="Held in Active Escrow" value={formatNaira(kpis.activeEscrow)} icon={Lock} color="amber" />
        <Kpi
          label="Users (Sellers / Buyers)"
          value={`${kpis.sellerCount} / ${kpis.buyerCount}`}
          icon={UsersIcon}
          color="blue"
        />
        <Kpi
          label="Dispute Rate"
          value={`${kpis.disputeRate.toFixed(1)}%`}
          icon={AlertTriangle}
          color={kpis.disputeRate > 10 ? "rose" : "amber"}
        />
      </div>

      <div className="no-scrollbar mt-6 flex gap-1.5 overflow-x-auto border-b border-slate-200 pb-px">
        {TABS.map((t) => {
          const Icon = TAB_ICON[t];
          const count = tabCount[t];
          const active = tab === t;
          return (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-medium transition-colors ${
                active
                  ? "bg-slate-900 text-white shadow-sm"
                  : "bg-white text-slate-500 ring-1 ring-inset ring-slate-200 hover:bg-slate-50"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t}
              {count !== undefined && (
                <span
                  className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-6">
        {tab === "Action Queue" && (
          <div className="space-y-10">
            <section>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <AlertTriangle className="h-4 w-4 text-rose-500" />
                Open Disputes
              </h2>
              <div className="mt-3 space-y-4">
                {disputedOrders.length === 0 && (
                  <p className="text-sm text-slate-500">No open disputes.</p>
                )}
                {disputedOrders.map((order) => (
                  <DisputeCard key={order.reference} {...order} />
                ))}
              </div>
            </section>

            <section>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Wallet className="h-4 w-4 text-amber-500" />
                Pending Manual Payouts
              </h2>
              <div className="mt-3 space-y-3">
                {pendingPayouts.length === 0 && (
                  <p className="text-sm text-slate-500">No pending manual payouts.</p>
                )}
                {pendingPayouts.map((p) => (
                  <PayoutRequestCard key={p.id} {...p} />
                ))}
              </div>
            </section>

            <section>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Receipt className="h-4 w-4 text-emerald-500" />
                Completed Payouts History
              </h2>
              <div className="mt-3 space-y-2">
                {paidPayouts.length === 0 && (
                  <p className="text-sm text-slate-500">No completed manual payouts yet.</p>
                )}
                {paidPayouts.map((p) => (
                  <PayoutRequestCard key={p.id} {...p} />
                ))}
              </div>
            </section>
          </div>
        )}

        {tab === "Users & Controls" && (
          <div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                placeholder="Search by name, business, email or phone…"
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm shadow-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
              />
            </div>
            <div className="mt-4 space-y-3">
              {filteredUsers.length === 0 && (
                <p className="text-sm text-slate-500">No matching users.</p>
              )}
              {filteredUsers.map((u) => (
                <UserRow key={u.id} user={u} />
              ))}
            </div>
          </div>
        )}

        {tab === "All Transactions" && (
          <div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={txQuery}
                  onChange={(e) => setTxQuery(e.target.value)}
                  placeholder="Search by reference, title, seller or buyer…"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm shadow-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
                />
              </div>
              <select
                value={txStatus}
                onChange={(e) => setTxStatus(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm shadow-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
              >
                <option value="ALL">All statuses</option>
                <option value="PENDING_PAYMENT">Pending Payment</option>
                <option value="FUNDED">Funded</option>
                <option value="DISPATCHED">Dispatched</option>
                <option value="DELIVERED_PENDING">Delivered (Pending)</option>
                <option value="COMPLETED">Completed</option>
                <option value="DISPUTED">Disputed</option>
                <option value="REFUNDED">Refunded</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </div>
            <div className="mt-4 space-y-3">
              {filteredTransactions.length === 0 && (
                <p className="text-sm text-slate-500">No matching transactions.</p>
              )}
              {filteredTransactions.map((t) => (
                <TransactionRow key={t.id} order={t} />
              ))}
            </div>
          </div>
        )}

        {tab === "Platform & Fee Config" && (
          <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5 sm:p-6">
            <ConfigForm config={config} />
          </div>
        )}

        {tab === "Audit Log" && (
          <div className="space-y-2">
            {auditLogs.length === 0 && (
              <p className="text-sm text-slate-500">No admin actions recorded yet.</p>
            )}
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="rounded-2xl bg-white p-4 text-xs shadow-sm ring-1 ring-slate-900/5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">{log.action}</span>
                  <span className="text-slate-400">
                    {new Date(log.createdAt).toLocaleString("en-NG")}
                  </span>
                </div>
                <p className="mt-1 text-slate-500">
                  {log.adminEmail} · {log.targetType}
                  {log.targetId ? ` (${log.targetId})` : ""}
                </p>
                {log.notes && <p className="mt-1 text-slate-600">{log.notes}</p>}
                {(log.previousValue != null || log.newValue != null) && (
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <pre className="overflow-x-auto rounded-lg bg-rose-50/60 p-2 text-[11px] text-rose-700">
                      {JSON.stringify(log.previousValue, null, 2)}
                    </pre>
                    <pre className="overflow-x-auto rounded-lg bg-emerald-50/60 p-2 text-[11px] text-emerald-700">
                      {JSON.stringify(log.newValue, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
