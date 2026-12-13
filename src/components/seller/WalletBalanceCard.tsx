"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { formatNaira } from "@/lib/money";
import {
  WALLET_VISIBILITY_EVENT,
  readWalletVisible,
} from "@/lib/walletVisibility";

export function WalletBalanceCard({ walletBalance }: { walletBalance: string }) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    setVisible(readWalletVisible());
    function onChange(event: Event) {
      setVisible((event as CustomEvent<boolean>).detail);
    }
    window.addEventListener(WALLET_VISIBILITY_EVENT, onChange);
    return () => window.removeEventListener(WALLET_VISIBILITY_EVENT, onChange);
  }, []);

  return (
    <div className="rounded-2xl bg-gradient-to-r from-emerald-600 to-emerald-700 px-5 py-4 text-white shadow-sm">
      <p className="text-xs font-medium text-emerald-100">Wallet Balance</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">
        {visible ? formatNaira(walletBalance) : "₦ ••••••"}
      </p>
      <Link
        href="/dashboard/seller/payouts"
        className="mt-3 flex w-full items-center justify-center rounded-lg bg-white/15 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/25"
      >
        Withdraw to Bank
      </Link>
    </div>
  );
}
