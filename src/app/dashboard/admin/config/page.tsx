import { getPlatformConfig } from "@/lib/config";
import { ConfigForm } from "../ConfigForm";

export default async function AdminConfigPage() {
  const config = await getPlatformConfig();

  return (
    <div className="mx-auto w-full max-w-3xl">
      <h1 className="text-xl font-semibold text-slate-900">Platform &amp; Fee Config</h1>
      <div className="mt-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5 sm:p-6">
        <ConfigForm
          config={{
            platformName: config.platformName,
            supportEmail: config.supportEmail,
            supportWhatsApp: config.supportWhatsApp,
            escrowFeePercent: config.escrowFeePercent,
            minEscrowFeeKobo: config.minEscrowFeeKobo,
            maxEscrowFeeKobo: config.maxEscrowFeeKobo,
            minOrderAmountKobo: config.minOrderAmountKobo,
            maxOrderAmountNaira: config.maxOrderAmountNaira,
            minWithdrawalKobo: config.minWithdrawalKobo,
            autoReleaseHours: config.autoReleaseHours,
            payoutSlaHours: config.payoutSlaHours,
            allowNewSignups: config.allowNewSignups,
            payoutsEnabled: config.payoutsEnabled,
            requireBankVerification: config.requireBankVerification,
            announcementBanner: config.announcementBanner,
          }}
        />
      </div>
    </div>
  );
}
