"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  Menu,
  X,
  Inbox,
  Users as UsersIcon,
  Receipt,
  TrendingUp,
  Share2,
  SlidersHorizontal,
  ScrollText,
  KeyRound,
} from "lucide-react";
import { adminLogoutAction } from "@/app/actions/auth";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  badgeKey?: "overview" | "users";
}

const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard/admin", label: "Overview & Action Queue", icon: Inbox, badgeKey: "overview" },
  { href: "/dashboard/admin/users", label: "Users & Controls", icon: UsersIcon, badgeKey: "users" },
  { href: "/dashboard/admin/transactions", label: "All Transactions", icon: Receipt },
  { href: "/dashboard/admin/revenue", label: "Revenue & Analytics", icon: TrendingUp },
  { href: "/dashboard/admin/affiliates", label: "Affiliate & Referrals", icon: Share2 },
  { href: "/dashboard/admin/config", label: "Platform & Fee Config", icon: SlidersHorizontal },
  { href: "/dashboard/admin/audit", label: "Security Audit Log", icon: ScrollText },
  { href: "/dashboard/admin/security", label: "Security Settings", icon: KeyRound },
];

function NavLinks({
  pathname,
  badges,
  onNavigate,
}: {
  pathname: string;
  badges: { overview: number; users: number };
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
                ? "bg-slate-900 text-white"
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
                  active ? "bg-white/20 text-white" : "bg-slate-200 text-slate-600"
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

export function AdminShell({
  platformName,
  adminEmail,
  badges,
  children,
}: {
  platformName: string;
  adminEmail: string;
  badges: { overview: number; users: number };
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 md:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element -- static vector logo, next/image's optimizer rejects SVG */}
            <img src="/logo.svg" alt={platformName} className="h-7 w-auto" />
            <span className="hidden rounded-full bg-slate-900 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white sm:inline-block">
              Admin
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-slate-500 sm:inline">{adminEmail}</span>
            <form action={adminLogoutAction}>
              <button className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-200">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-6xl">
        <aside className="hidden w-64 shrink-0 border-r border-slate-100 px-3 py-6 md:block">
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
                <img src="/logo.svg" alt={platformName} className="h-7 w-auto" />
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

        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 sm:py-8">{children}</main>
      </div>
    </div>
  );
}
