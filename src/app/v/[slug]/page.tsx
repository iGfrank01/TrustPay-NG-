import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ShoppingBag, MapPin } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getPlatformConfig } from "@/lib/config";
import { formatNaira } from "@/lib/money";
import { waLink } from "@/lib/whatsapp";
import { OrderPageHeader } from "@/components/OrderPageHeader";
import { SellerConversionCard } from "@/components/SellerConversionCard";
import { SellerTrustBadge } from "@/app/pay/[reference]/SellerTrustBadge";
import { Footer } from "@/app/(marketing)/_components/Footer";

const FUNDED_OR_LATER = [
  "FUNDED",
  "DISPATCHED",
  "DELIVERED_PENDING",
  "COMPLETED",
  "DISPUTED",
  "REFUNDED",
] as const;

const getVendorData = cache(async (slug: string) => {
  const seller = await prisma.user.findUnique({ where: { vendorSlug: slug } });
  if (!seller || seller.role !== "SELLER" || seller.isSuspended) return null;

  const [completedCount, disputeCount, fundedOrLaterCount, products] = await Promise.all([
    prisma.escrowTransaction.count({
      where: { sellerId: seller.id, status: "COMPLETED" },
    }),
    prisma.dispute.count({ where: { transaction: { sellerId: seller.id } } }),
    prisma.escrowTransaction.count({
      where: { sellerId: seller.id, status: { in: [...FUNDED_OR_LATER] } },
    }),
    prisma.productLink.findMany({
      where: { sellerId: seller.id, isActive: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return { seller, completedCount, disputeCount, fundedOrLaterCount, products };
});

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const config = await getPlatformConfig();
  const data = await getVendorData(slug);
  if (!data) return { title: `Vendor not found — ${config.platformName}` };

  const { seller, completedCount } = data;
  const name = seller.businessName || seller.fullName;
  const escrowLabel =
    completedCount > 0
      ? `${completedCount} Completed Escrow${completedCount === 1 ? "" : "s"}`
      : "New Vendor";
  const title = `${name} — ${
    seller.isVerifiedVendor ? "Verified Vendor on" : "Vendor on"
  } ${config.platformName} (${escrowLabel})`;
  const description = `Shop with buyer-protected escrow — funds only release to ${name} after you confirm delivery. Browse their storefront on ${config.platformName}.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      siteName: config.platformName,
      type: "profile",
    },
    twitter: {
      card: "summary",
      title,
      description,
    },
  };
}

export default async function VendorStorefrontPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const config = await getPlatformConfig();
  const data = await getVendorData(slug);
  if (!data) notFound();

  const { seller, completedCount, disputeCount, fundedOrLaterCount, products } = data;
  const name = seller.businessName || seller.fullName;
  const disputeRate =
    fundedOrLaterCount > 0 ? (disputeCount / fundedOrLaterCount) * 100 : 0;
  const memberSince = seller.createdAt.toLocaleDateString("en-NG", {
    month: "long",
    year: "numeric",
  });

  const requestEscrowUrl = waLink(
    seller.phone,
    `Hi, I found your verified ${config.platformName} storefront and would like to place an escrow-protected order!`
  );

  return (
    <div className="mx-auto w-full max-w-md pb-10">
      <OrderPageHeader platformName={config.platformName} ownerId={seller.id} />

      <div className="px-4 py-6">
        <div className="rounded-2xl bg-white p-6 text-center shadow-sm ring-1 ring-slate-900/5">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 text-xl font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
            {initials(name)}
          </div>
          <h1 className="mt-3 text-lg font-semibold text-slate-900">{name}</h1>

          {seller.storeBio && (
            <p className="mt-1.5 text-sm text-slate-600">{seller.storeBio}</p>
          )}

          {seller.storeLocation && (
            <p className="mt-1 flex items-center justify-center gap-1 text-xs text-slate-500">
              <MapPin className="h-3.5 w-3.5" />
              {seller.storeLocation}
            </p>
          )}

          <div className="mt-2 flex justify-center">
            <SellerTrustBadge
              isVerifiedVendor={seller.isVerifiedVendor}
              completedCount={completedCount}
              disputeCount={disputeCount}
              kycTier={seller.kycTier}
            />
          </div>

          <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-4 text-center">
            <div>
              <dt className="text-[10px] uppercase tracking-wide text-slate-400">
                Completed
              </dt>
              <dd className="mt-0.5 text-sm font-semibold text-slate-900">
                {completedCount}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase tracking-wide text-slate-400">
                Dispute Rate
              </dt>
              <dd className="mt-0.5 text-sm font-semibold text-slate-900">
                {disputeRate.toFixed(1)}%
              </dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase tracking-wide text-slate-400">
                Member Since
              </dt>
              <dd className="mt-0.5 text-sm font-semibold text-slate-900">
                {memberSince}
              </dd>
            </div>
          </dl>

          <a
            href={requestEscrowUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-5 block rounded-lg bg-emerald-600 px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-emerald-700"
          >
            Message Seller on WhatsApp to Request Escrow Link
          </a>
        </div>

        <div className="mt-6">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <ShoppingBag className="h-4 w-4 text-brand" />
            Products
          </h2>

          {products.length === 0 ? (
            <p className="mt-3 rounded-xl bg-white p-4 text-sm text-slate-500 shadow-sm ring-1 ring-slate-900/5">
              No reusable products yet — message {name.split(" ")[0]} on
              WhatsApp above to request an escrow-protected order.
            </p>
          ) : (
            <ul className="mt-3 space-y-3">
              {products.map((p) => (
                <li
                  key={p.id}
                  className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5"
                >
                  <p className="font-medium text-slate-900">{p.title}</p>
                  <p className="mt-1 text-sm text-slate-500">{p.description}</p>
                  <div className="mt-2 flex justify-between text-xs text-slate-500">
                    <span>Item: {formatNaira(p.itemAmount)}</span>
                    <span>Delivery: {formatNaira(p.deliveryFee)}</span>
                  </div>
                  <Link
                    href={`/buy/${p.slug}`}
                    className="mt-3 block rounded-lg bg-brand px-4 py-2 text-center text-sm font-semibold text-white hover:bg-brand-dark"
                  >
                    Buy Safely with Escrow
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-slate-400">
          Every purchase here is protected by {config.platformName} escrow — funds are only
          released to the seller after you confirm delivery.
        </p>

        <SellerConversionCard allowNewSignups={config.allowNewSignups} ownerId={seller.id} />
      </div>
      <Footer platformName={config.platformName} />
    </div>
  );
}
