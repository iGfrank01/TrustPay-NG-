"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import { Menu, X, Home, ListOrdered, Wallet, Gift, UserCog, Eye, EyeOff } from "lucide-react";
import { formatNaira } from "@/lib/money";

const BALANCE_VISIBLE_KEY = "tp_wallet_balance_visible";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  badgeKey?: "orders" | "payouts";
}

const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard/seller", label: "Home", icon: Home },
  {
    href: "/dashboard/seller/orders",
    label: "Orders & Transactions",
    icon: ListOrdered,
    badgeKey: "orders",
  },
  {
    href: "/dashboard/seller/payouts",
    label: "Payouts & Bank Account",
    icon: Wallet,
    badgeKey: "payouts",
  },
  { href: "/dashboard/seller/referrals", label: "Refer & Earn", icon: Gift },
  { href: "/dashboard/seller/account", label: "Account & Profile", icon: UserCog },
];

function NavLinks({
  pathname,
  badges,
  onNavigate,
}: {
  pathname: string;
  badges: { orders: number; payouts: number };
  onNavigate?: () => void;
}) {
  return (
    <nav className="space-y-1">
      {NAV_ITEMS.map((item) => {
        const active = pathname === item.href;
        const Icon = item.icon;
        const badge = item.badgeKey ? badges[item.badgeKey] : 0;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={`flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
              active
                ? "bg-emerald-50 text-emerald-700"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Icon className="h-4 w-4 shrink-0" />
              {item.label}
            </span>
            {badge > 0 && (
              <span
                className={`rounded-full px-1.5 text-[10px] font-semibold ${
                  active ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-600"
                }`}
              >
                {badge}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

export function SellerShell({
  platformName,
  walletBalance,
  badges,
  children,
}: {
  platformName: string;
  walletBalance: string;
  badges: { orders: number; payouts: number };
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [balanceVisible, setBalanceVisible] = useState(true);
  const pathname = usePathname();

  useEffect(() => {
    const stored = window.localStorage.getItem(BALANCE_VISIBLE_KEY);
    if (stored === "0") setBalanceVisible(false);
  }, []);

  function toggleBalanceVisible() {
    setBalanceVisible((prev) => {
      const next = !prev;
      window.localStorage.setItem(BALANCE_VISIBLE_KEY, next ? "1" : "0");
      return next;
    });
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-100 bg-white/90 backdrop-blur">
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 md:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element -- static vector logo, next/image's optimizer rejects SVG */}
            <img src="/logo.svg" alt={platformName} width={120} height={31} />
          </div>
          <div className="flex items-center gap-1.5">
            <Link
              href="/dashboard/seller/payouts"
              className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold tabular-nums text-emerald-700 ring-1 ring-inset ring-emerald-600/20 hover:bg-emerald-100"
            >
              {balanceVisible ? formatNaira(walletBalance) : "₦ ••••••"}
            </Link>
            <button
              type="button"
              onClick={toggleBalanceVisible}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label={balanceVisible ? "Hide balance" : "Show balance"}
            >
              {balanceVisible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            </button>
            <Link
              href="/dashboard/seller/payouts"
              className="rounded-full bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Withdraw
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-5xl">
        <aside className="hidden w-60 shrink-0 border-r border-slate-100 px-3 py-6 md:block">
          <NavLinks pathname={pathname} badges={badges} />
        </aside>

        {open && (
          <div className="fixed inset-0 z-40 md:hidden">
            <div
              className="absolute inset-0 bg-slate-900/40"
              onClick={() => setOpen(false)}
            />
            <div className="absolute inset-y-0 left-0 w-72 bg-white p-4 shadow-xl">
              <div className="flex items-center justify-between">
                {/* eslint-disable-next-line @next/next/no-img-element -- static vector logo, next/image's optimizer rejects SVG */}
                <img src="/logo.svg" alt={platformName} width={120} height={31} />
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close menu"
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="mt-6">
                <NavLinks
                  pathname={pathname}
                  badges={badges}
                  onNavigate={() => setOpen(false)}
                />
              </div>
            </div>
          </div>
        )}

        <main className="min-w-0 flex-1 px-4 py-6">{children}</main>
      </div>
    </div>
  );
}
