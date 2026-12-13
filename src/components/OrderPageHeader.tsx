import Link from "next/link";
import { getCurrentSeller } from "@/lib/session";

/** Sticky top bar shared by the buyer-facing order pages (/pay, /verify-delivery):
 *  the TrustPay logo always goes home, and the right-hand link is role-aware —
 *  a signed-in seller gets taken back to their dashboard, anyone else (buyer or
 *  guest) gets invited to become a seller. Keeps those pages from ever being a
 *  dead end. */
export async function OrderPageHeader({ platformName }: { platformName: string }) {
  const seller = await getCurrentSeller();

  return (
    <header className="sticky top-0 z-10 border-b border-slate-100 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-md items-center justify-between px-4 py-3">
        <Link href="/" className="flex items-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- static vector logo, next/image's optimizer rejects SVG */}
          <img src="/logo.svg" alt={platformName} width={120} height={31} />
        </Link>
        {seller ? (
          <Link
            href="/dashboard/seller"
            className="text-sm font-semibold text-brand hover:text-brand-dark"
          >
            ← Back to Seller Dashboard
          </Link>
        ) : (
          <Link
            href="/login?mode=signup"
            className="rounded-full bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-dark"
          >
            Sell with TrustPay →
          </Link>
        )}
      </div>
    </header>
  );
}
