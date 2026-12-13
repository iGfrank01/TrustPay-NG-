import { notFound } from "next/navigation";
import Link from "next/link";
import { ShoppingBag } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getPlatformConfig } from "@/lib/config";
import { formatNaira } from "@/lib/money";
import { SellerTrustBadge } from "@/app/pay/[reference]/SellerTrustBadge";

export default async function VendorStorefrontPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const config = await getPlatformConfig();

  const seller = await prisma.user.findUnique({
    where: { vendorSlug: slug },
  });
  if (!seller || seller.role !== "SELLER" || seller.isSuspended) notFound();

  const [completedCount, disputeCount, products] = await Promise.all([
    prisma.escrowTransaction.count({
      where: { sellerId: seller.id, status: "COMPLETED" },
    }),
    prisma.dispute.count({ where: { transaction: { sellerId: seller.id } } }),
    prisma.productLink.findMany({
      where: { sellerId: seller.id, isActive: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return (
    <div className="mx-auto w-full max-w-md pb-10">
      <div className="border-b border-slate-100 px-4 py-6 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element -- static vector logo, next/image's optimizer rejects SVG */}
        <img src="/logo.svg" alt={config.platformName} className="mx-auto h-6 w-auto" />
      </div>

      <div className="px-4 py-6">
        <div className="rounded-2xl bg-white p-6 text-center shadow-sm ring-1 ring-slate-900/5">
          <h1 className="text-lg font-semibold text-slate-900">
            {seller.businessName || seller.fullName}
          </h1>
          <div className="mt-2 flex justify-center">
            <SellerTrustBadge
              isVerifiedVendor={seller.isVerifiedVendor}
              completedCount={completedCount}
              disputeCount={disputeCount}
              kycTier={seller.kycTier}
            />
          </div>
        </div>

        <div className="mt-6">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <ShoppingBag className="h-4 w-4 text-brand" />
            Products
          </h2>

          {products.length === 0 ? (
            <p className="mt-3 rounded-xl bg-white p-4 text-sm text-slate-500 shadow-sm ring-1 ring-slate-900/5">
              No active products yet. Check back soon.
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
                  <div className="mt-3 flex items-center justify-between">
                    <span className="text-base font-semibold text-slate-900">
                      {formatNaira(p.itemAmount)}
                    </span>
                    <Link
                      href={`/buy/${p.slug}`}
                      className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
                    >
                      Buy Securely
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-slate-400">
          Every purchase here is protected by {config.platformName} escrow — funds are only
          released to the seller after you confirm delivery.
        </p>
      </div>
    </div>
  );
}
