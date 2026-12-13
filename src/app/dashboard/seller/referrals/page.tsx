import { redirect } from "next/navigation";
import { getCurrentSeller } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getPlatformConfig } from "@/lib/config";
import { getAppOrigin } from "@/lib/url";
import { ensureReferralCode } from "@/lib/referral";
import { formatNaira, koboToNaira } from "@/lib/money";
import { ReferralShareCard } from "./ReferralShareCard";

export default async function SellerReferralsPage() {
  const seller = await getCurrentSeller();
  if (!seller) redirect("/login");

  const config = await getPlatformConfig();

  if (!config.referralsEnabled) {
    return (
      <div className="mx-auto w-full max-w-md">
        <h1 className="text-xl font-semibold text-slate-900">Refer &amp; Earn</h1>
        <p className="mt-4 rounded-2xl bg-white p-6 text-sm text-slate-500 shadow-sm ring-1 ring-slate-900/5">
          The affiliate program is currently paused. Check back soon.
        </p>
      </div>
    );
  }

  const [referralCode, appOrigin] = await Promise.all([
    ensureReferralCode(seller.id, seller.referralCode),
    getAppOrigin(),
  ]);
  const referralLink = `${appOrigin}/login?ref=${referralCode}`;

  const [invitedCount, activeCount] = await Promise.all([
    prisma.user.count({ where: { referredById: seller.id } }),
    prisma.user.count({
      where: {
        referredById: seller.id,
        sales: { some: { status: { not: "PENDING_PAYMENT" } } },
      },
    }),
  ]);

  const rewardLines: string[] = [];
  if (config.referralBonusKobo > 0) {
    rewardLines.push(
      `${formatNaira(koboToNaira(config.referralBonusKobo))} bonus per active vendor you refer`
    );
  }
  if (config.referralCommissionPercent > 0) {
    rewardLines.push(
      `${config.referralCommissionPercent}% of their escrow fees, ongoing`
    );
  }

  return (
    <div className="mx-auto w-full max-w-md space-y-6">
      <h1 className="text-xl font-semibold text-slate-900">Refer &amp; Earn</h1>

      <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
        <p className="text-sm text-slate-600">
          Invite other vendors to {config.platformName} and earn rewards when
          they start selling with escrow protection.
        </p>
        {rewardLines.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm text-emerald-700">
            {rewardLines.map((line) => (
              <li key={line}>✓ {line}</li>
            ))}
          </ul>
        )}

        <ReferralShareCard referralLink={referralLink} platformName={config.platformName} />
      </section>

      <section className="grid grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white p-4 text-center shadow-sm ring-1 ring-slate-900/5">
          <p className="text-2xl font-bold text-slate-900">{invitedCount}</p>
          <p className="text-xs text-slate-500">Vendors Invited</p>
        </div>
        <div className="rounded-2xl bg-white p-4 text-center shadow-sm ring-1 ring-slate-900/5">
          <p className="text-2xl font-bold text-slate-900">{activeCount}</p>
          <p className="text-xs text-slate-500">Active Referrals</p>
        </div>
      </section>
    </div>
  );
}
