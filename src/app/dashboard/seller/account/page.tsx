import { redirect } from "next/navigation";
import { getCurrentSeller } from "@/lib/session";
import { logoutAction } from "@/app/actions/auth";
import { getPlatformConfig } from "@/lib/config";
import { getAppOrigin } from "@/lib/url";
import { ensureVendorSlug } from "@/lib/vendor";
import { StorefrontLinkCard } from "@/components/StorefrontLinkCard";
import { MetaSetupForm } from "./MetaSetupForm";
import { StoreProfileForm } from "./StoreProfileForm";
import KycCard from "./KycCard";
import Link from "next/link";

export default async function SellerAccountPage() {
  const seller = await getCurrentSeller();
  if (!seller) redirect("/login");
  const config = await getPlatformConfig();

  const [vendorSlug, appOrigin] = await Promise.all([
    ensureVendorSlug(seller.id, seller.vendorSlug, seller.businessName || seller.fullName),
    getAppOrigin(),
  ]);
  const storefrontLink = `${appOrigin}/v/${vendorSlug}`;

  return (
    <div className="mx-auto w-full max-w-md space-y-6">
      <h1 className="text-xl font-semibold text-slate-900">Account &amp; Profile</h1>

      <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-lg font-semibold text-slate-900">
              {seller.businessName || seller.fullName}
            </p>
            {seller.businessName && (
              <p className="text-sm text-slate-500">{seller.fullName}</p>
            )}
          </div>
          {seller.isVerifiedVendor && (
            <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
              ✓ Verified Vendor
            </span>
          )}
        </div>
        <dl className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-sm">
          <div className="flex justify-between">
            <dt className="text-slate-500">Email</dt>
            <dd className="text-slate-900">{seller.email}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-500">Phone</dt>
            <dd className="text-slate-900">{seller.phone}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-500">Member since</dt>
            <dd className="text-slate-900">
              {seller.createdAt.toLocaleDateString("en-NG")}
            </dd>
          </div>
        </dl>
      </section>

      <KycCard
        kycTier={seller.kycTier}
        kycStatus={seller.kycStatus}
        kycIdType={seller.kycIdType}
        kycRejectionReason={seller.kycRejectionReason}
        tier1Cap={config.tier1MaxOrderNaira}
        tier2Cap={config.tier2MaxOrderNaira}
        tier3Cap={config.maxOrderAmountNaira}
      />

      <StorefrontLinkCard storefrontLink={storefrontLink} platformName={config.platformName} />

      <StoreProfileForm storeBio={seller.storeBio} storeLocation={seller.storeLocation} />

      <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
        <h2 className="text-sm font-semibold text-slate-900">Product Links</h2>
        <p className="mt-1 text-sm text-slate-500">
          Create permanent links for your bio or ads, and set up auto-replies for
          Instagram/Facebook comments.
        </p>
        <Link
          href="/dashboard/seller/products"
          className="mt-3 inline-block text-sm font-semibold text-brand hover:underline"
        >
          Manage Product Links →
        </Link>
      </section>

      <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
        <h2 className="text-sm font-semibold text-slate-900">
          Instagram / Facebook Auto-Reply
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          Connect your Page so comments like &ldquo;how much&rdquo; or &ldquo;I need
          this&rdquo; get an automatic public reply and a DM with your product link.
          Requires a Page Access Token from Meta&apos;s developer tools.
        </p>
        <div className="mt-4">
          <MetaSetupForm
            metaPageId={seller.metaPageId}
            connected={Boolean(seller.metaPageId && seller.metaPageAccessToken)}
          />
        </div>
      </section>

      <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
        <h2 className="text-sm font-semibold text-slate-900">Security</h2>
        <p className="mt-2 text-sm text-slate-600">
          Reset your password any time from the sign-in page.
        </p>
        <a
          href="/forgot-password"
          className="mt-2 inline-block text-sm font-semibold text-brand hover:underline"
        >
          Change Password
        </a>
      </section>

      <form action={logoutAction}>
        <button className="w-full rounded-lg px-4 py-2.5 text-center text-sm font-semibold text-rose-600 ring-1 ring-inset ring-rose-200 hover:bg-rose-50">
          Sign Out
        </button>
      </form>
    </div>
  );
}
