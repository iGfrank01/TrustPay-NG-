import Link from "next/link";
import { getCurrentSeller } from "@/lib/session";

/** Subtle seller-acquisition CTA shown below the escrow-protection notice on
 *  buyer-facing storefront/checkout pages. Hidden when new sign-ups are
 *  closed (nowhere useful to send the tap). When `ownerId` is given (the
 *  storefront/order's own seller), only that seller has it hidden — anyone
 *  else, including a different signed-in seller just browsing, still sees
 *  the invite. Without `ownerId`, any signed-in seller has it hidden. */
export async function SellerConversionCard({
  allowNewSignups,
  ownerId,
}: {
  allowNewSignups: boolean;
  ownerId?: string;
}) {
  if (!allowNewSignups) return null;
  const seller = await getCurrentSeller();
  const isOwner = ownerId !== undefined ? seller?.id === ownerId : Boolean(seller);
  if (isOwner) return null;

  return (
    <div className="mt-4 rounded-xl bg-slate-50 p-4 text-center ring-1 ring-slate-900/5">
      <p className="text-xs text-slate-500">
        Are you an Instagram or WhatsApp vendor? Protect your sales and get
        paid instantly —{" "}
        <Link
          href="/login?mode=signup"
          className="font-semibold text-brand hover:underline"
        >
          Create a Free Seller Account →
        </Link>
      </p>
    </div>
  );
}
