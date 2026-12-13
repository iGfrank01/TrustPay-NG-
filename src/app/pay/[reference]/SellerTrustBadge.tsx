import { ShieldCheck } from "lucide-react";

export function SellerTrustBadge({
  isVerifiedVendor,
  completedCount,
  disputeCount,
}: {
  isVerifiedVendor: boolean;
  completedCount: number;
  disputeCount: number;
}) {
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2">
      {isVerifiedVendor && (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
          <ShieldCheck className="h-3.5 w-3.5" />
          Verified Vendor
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
