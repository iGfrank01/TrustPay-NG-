import { prisma } from "@/lib/prisma";
import { getPlatformConfig } from "@/lib/config";
import { AffiliateConfigForm } from "./AffiliateConfigForm";

export default async function AdminAffiliatesPage() {
  const config = await getPlatformConfig();

  const referrers = await prisma.user.findMany({
    where: { referralCode: { not: null } },
    select: {
      id: true,
      fullName: true,
      businessName: true,
      referralCode: true,
      _count: { select: { referrals: true } },
    },
  });

  const leaderboard = referrers
    .filter((r) => r._count.referrals > 0)
    .sort((a, b) => b._count.referrals - a._count.referrals)
    .slice(0, 10);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-8">
      <h1 className="text-xl font-semibold text-slate-900">Affiliate &amp; Referral Settings</h1>

      <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5 sm:p-6">
        <AffiliateConfigForm
          referralsEnabled={config.referralsEnabled}
          referralBonusKobo={config.referralBonusKobo}
          referralCommissionPercent={config.referralCommissionPercent}
        />
      </section>

      <section>
        <h2 className="text-sm font-semibold text-slate-900">Top Referring Vendors</h2>
        <div className="mt-3 space-y-2">
          {leaderboard.length === 0 && (
            <p className="text-sm text-slate-500">No referrals yet.</p>
          )}
          {leaderboard.map((r, i) => (
            <div
              key={r.id}
              className="flex items-center justify-between rounded-xl bg-white p-3.5 shadow-sm ring-1 ring-slate-900/5"
            >
              <div className="flex items-center gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                  {i + 1}
                </span>
                <div>
                  <p className="text-sm font-medium text-slate-900">
                    {r.businessName || r.fullName}
                  </p>
                  <p className="font-mono text-xs text-slate-400">{r.referralCode}</p>
                </div>
              </div>
              <p className="text-sm font-bold text-slate-900">
                {r._count.referrals} invited
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
