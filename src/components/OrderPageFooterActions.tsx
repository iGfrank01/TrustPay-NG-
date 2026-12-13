import Link from "next/link";
import { getCurrentSeller } from "@/lib/session";

/** Bottom nav for the buyer-facing order pages — never leaves a visitor stuck
 *  on a finished order with nowhere to go. */
export async function OrderPageFooterActions({
  reference,
  variant,
}: {
  reference: string;
  /** "pay": shown on /pay/[reference]. "verify": shown on /verify-delivery/[reference]. */
  variant: "pay" | "verify";
}) {
  const seller = await getCurrentSeller();

  if (seller) {
    return (
      <Link
        href="/dashboard/seller"
        className="mt-6 block text-center text-sm font-semibold text-brand hover:text-brand-dark"
      >
        Return to Dashboard
      </Link>
    );
  }

  if (variant === "verify") {
    return (
      <Link
        href={`/pay/${reference}`}
        className="mt-6 block text-center text-sm font-semibold text-brand hover:text-brand-dark"
      >
        Track Order Receipt
      </Link>
    );
  }

  return (
    <Link
      href="/login"
      className="mt-6 block text-center text-sm font-semibold text-brand hover:text-brand-dark"
    >
      Create an Escrow Link
    </Link>
  );
}
