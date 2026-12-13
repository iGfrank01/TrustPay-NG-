import { redirect } from "next/navigation";
import { getCurrentSeller } from "@/lib/session";
import { getPlatformConfig, resolveSellerFeePercent } from "@/lib/config";
import { formatNaira } from "@/lib/money";
import { getAppOrigin } from "@/lib/url";
import { ensureVendorSlug } from "@/lib/vendor";
import { StorefrontLinkCard } from "@/components/StorefrontLinkCard";
import { CreateLinkForm } from "./CreateLinkForm";

export default async function SellerHomePage() {
  const seller = await getCurrentSeller();
  if (!seller) redirect("/login");

  const config = await getPlatformConfig();
  const feeConfig = {
    feePercent: resolveSellerFeePercent(seller, config),
    minFeeKobo: config.minEscrowFeeKobo,
    maxFeeKobo: config.maxEscrowFeeKobo,
  };

  const [vendorSlug, appOrigin] = await Promise.all([
    ensureVendorSlug(seller.id, seller.vendorSlug, seller.businessName || seller.fullName),
    getAppOrigin(),
  ]);
  const storefrontLink = `${appOrigin}/v/${vendorSlug}`;

  return (
    <div className="mx-auto w-full max-w-md space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">
          Hi, {(seller.businessName || seller.fullName).split(" ")[0]}
        </h1>
        <p className="text-sm text-slate-500">
          Create a secure escrow payment link to get paid.
        </p>
      </div>

      <div className="rounded-2xl bg-gradient-to-r from-emerald-600 to-emerald-700 px-5 py-4 text-white shadow-sm">
        <p className="text-xs font-medium text-emerald-100">Wallet Balance</p>
        <p className="mt-1 text-2xl font-bold">
          {formatNaira(seller.walletBalance.toString())}
        </p>
      </div>

      <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
        <h2 className="text-sm font-semibold text-slate-900">New Escrow Link</h2>
        <div className="mt-4">
          <CreateLinkForm
            feeConfig={feeConfig}
            allowDepositMode={config.allowDepositMode}
            defaultDepositPercent={config.defaultDepositPercent}
          />
        </div>
      </section>

      <StorefrontLinkCard storefrontLink={storefrontLink} platformName={config.platformName} />
    </div>
  );
}
