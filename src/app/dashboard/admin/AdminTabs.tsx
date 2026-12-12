"use client";

import { useMemo, useState } from "react";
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

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
        {label}
      </p>
      <p className="mt-1 text-xl font-semibold text-slate-900">{value}</p>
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

  return (
    <div className="mt-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Total GMV Processed" value={formatNaira(kpis.gmv)} />
        <Kpi label="Net Platform Revenue" value={formatNaira(kpis.netRevenue)} />
        <Kpi label="Held in Active Escrow" value={formatNaira(kpis.activeEscrow)} />
        <Kpi
          label="Users (Sellers / Buyers)"
          value={`${kpis.sellerCount} / ${kpis.buyerCount}`}
        />
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Dispute Rate" value={`${kpis.disputeRate.toFixed(1)}%`} />
      </div>

      <div className="mt-8 flex flex-wrap gap-2 border-b border-slate-200">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`-mb-px rounded-t-lg px-3 py-2 text-sm font-medium transition-colors ${
              tab === t
                ? "border-b-2 border-brand text-brand"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {tab === "Action Queue" && (
          <div className="space-y-10">
            <section>
              <h2 className="text-sm font-semibold text-slate-900">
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
              <h2 className="text-sm font-semibold text-slate-900">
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
              <h2 className="text-sm font-semibold text-slate-900">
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
            <input
              value={userQuery}
              onChange={(e) => setUserQuery(e.target.value)}
              placeholder="Search by name, business, email or phone…"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
            />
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
              <input
                value={txQuery}
                onChange={(e) => setTxQuery(e.target.value)}
                placeholder="Search by reference, title, seller or buyer…"
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
              />
              <select
                value={txStatus}
                onChange={(e) => setTxStatus(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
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

        {tab === "Platform & Fee Config" && <ConfigForm config={config} />}

        {tab === "Audit Log" && (
          <div className="space-y-2">
            {auditLogs.length === 0 && (
              <p className="text-sm text-slate-500">No admin actions recorded yet.</p>
            )}
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="rounded-xl bg-white p-4 text-xs shadow-sm ring-1 ring-slate-900/5"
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
