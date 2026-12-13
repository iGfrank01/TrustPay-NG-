"use client";

import { useState } from "react";
import { Store } from "lucide-react";

export function StorefrontLinkCard({
  storefrontLink,
  platformName,
}: {
  storefrontLink: string;
  platformName: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleShare = async () => {
    const shareData = {
      title: `My store on ${platformName}`,
      text: `Shop with buyer-protected escrow — check out my storefront:`,
      url: storefrontLink,
    };
    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch {
        // user cancelled — fall through to clipboard fallback
      }
    }
    await navigator.clipboard.writeText(storefrontLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <Store className="h-4 w-4 text-brand" />
        Storefront Bio Link
      </h2>
      <p className="mt-1 text-sm text-slate-500">
        One link for your Instagram/TikTok bio showing your verified badge and active products.
      </p>
      <input
        readOnly
        value={storefrontLink}
        className="mt-3 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-700"
      />
      <button
        type="button"
        onClick={handleShare}
        className="mt-2 w-full rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
      >
        {copied ? "Copied!" : "Copy Storefront Bio Link"}
      </button>
    </div>
  );
}
