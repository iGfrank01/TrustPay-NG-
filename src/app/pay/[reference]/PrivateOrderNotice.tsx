import { ShieldCheck } from "lucide-react";

/**
 * Shown instead of the full Tracker to any visitor who isn't the seller and
 * doesn't hold this order's buyer token — status only, no delivery OTP, no
 * buyer PII, no dispute detail, no action buttons.
 */
export function PrivateOrderNotice() {
  return (
    <div className="flex flex-col items-center gap-2 py-4 text-center">
      <ShieldCheck className="h-6 w-6 text-slate-400" />
      <p className="text-sm text-slate-600">
        This order&apos;s details are private to the buyer.
      </p>
      <p className="text-xs text-slate-400">
        If this is your order, open it using the secure link sent to your
        phone or email at checkout.
      </p>
    </div>
  );
}
