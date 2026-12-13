"use client";

import { useState } from "react";

export function ReferralShareCard({
  referralLink,
  platformName,
}: {
  referralLink: string;
  platformName: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleShare = async () => {
    const shareData = {
      title: `Sell with ${platformName}`,
      text: `Join me on ${platformName} — secure escrow for social commerce sellers. Sign up with my link:`,
      url: referralLink,
    };
    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch {
        // user cancelled — fall through to clipboard fallback
      }
    }
    await navigator.clipboard.writeText(referralLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="mt-4 rounded-xl bg-emerald-50 p-4 ring-1 ring-emerald-600/20">
      <p className="text-xs font-medium text-emerald-800">Your referral link</p>
      <input
        readOnly
        value={referralLink}
        className="mt-2 w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs text-slate-700"
      />
      <button
        type="button"
        onClick={handleShare}
        className="mt-2 w-full rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
      >
        {copied ? "Copied!" : "Copy & Share Referral Link"}
      </button>
    </div>
  );
}
