import { ShieldCheck, BadgeCheck } from "lucide-react";

const TIER_LABEL: Record<number, string> = {
  1: "Tier 1",
  2: "Tier 2 • NIN/BVN Verified",
  3: "Tier 3 • CAC Verified",
};

export function SellerTrustBadge({
  isVerifiedVendor,
  completedCount,
  disputeCount,
  kycTier,
}: {
  isVerifiedVendor: boolean;
  completedCount: number;
  disputeCount: number;
  kycTier: number;
}) {
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2">
      {isVerifiedVendor && (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
          <ShieldCheck className="h-3.5 w-3.5" />
          Verified Vendor
        </span>
      )}
      {kycTier >= 2 && (
        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-600/20">
          <BadgeCheck className="h-3.5 w-3.5" />
          {TIER_LABEL[kycTier]}
        </span>
      )}
      <span className="text-xs text-slate-500">
        {completedCount === 0
          ? "New Vendor • Protected by TrustPay Escrow"
          : `${completedCount} Completed Escrow${completedCount === 1 ? "" : "s"} • ${disputeCount} Dispute${disputeCount === 1 ? "" : "s"}`}
      </span>
    </div>
  );
}
