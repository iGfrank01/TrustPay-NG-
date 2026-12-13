import Link from "next/link";
import { getCurrentSeller } from "@/lib/session";

/** Sticky top bar shared by the buyer-facing order pages (/pay, /verify-delivery,
 *  /v/[slug]): the TrustPay logo always goes home, and the right-hand link is
 *  role-aware. When `ownerId` is given (the storefront/order's own seller),
 *  only that specific seller sees "← Dashboard" — everyone else, including a
 *  different signed-in seller just browsing, sees the sign-up invite, since
 *  this is their one chance to convert into a seller too. Without `ownerId`
 *  (pages with no single clear owner) any signed-in seller sees "← Dashboard".
 *  Keeps those pages from ever being a dead end. */
export async function OrderPageHeader({
  platformName,
  ownerId,
}: {
  platformName: string;
  ownerId?: string;
}) {
  const seller = await getCurrentSeller();
  const showDashboardLink =
    ownerId !== undefined ? seller?.id === ownerId : Boolean(seller);

  return (
    <header className="sticky top-0 z-10 border-b border-slate-100 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-md items-center justify-between gap-2 px-4 py-3">
        <Link href="/" className="flex shrink-0 items-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- static vector logo, next/image's optimizer rejects SVG */}
          <img src="/logo.svg" alt={platformName} width={120} height={31} />
        </Link>
        {showDashboardLink ? (
          <Link
            href="/dashboard/seller"
            className="whitespace-nowrap rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
          >
            ← Dashboard
          </Link>
        ) : (
          <Link
            href="/login?mode=signup"
            className="whitespace-nowrap rounded-full bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-dark"
          >
            Sell with TrustPay →
          </Link>
        )}
      </div>
    </header>
  );
}
