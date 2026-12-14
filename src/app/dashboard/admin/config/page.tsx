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
            tier1MaxOrderNaira: config.tier1MaxOrderNaira,
            tier2MaxOrderNaira: config.tier2MaxOrderNaira,
            maxOrderAmountNaira: config.maxOrderAmountNaira,
            minWithdrawalKobo: config.minWithdrawalKobo,
            autoReleaseHours: config.autoReleaseHours,
            payoutSlaHours: config.payoutSlaHours,
            allowNewSignups: config.allowNewSignups,
            requireSignupOtp: config.requireSignupOtp,
            signupOtpExpiryMinutes: config.signupOtpExpiryMinutes,
            signupOtpResendCooldownSeconds: config.signupOtpResendCooldownSeconds,
            payoutsEnabled: config.payoutsEnabled,
            requireBankVerification: config.requireBankVerification,
            allowDepositMode: config.allowDepositMode,
            defaultDepositPercent: config.defaultDepositPercent,
            announcementBanner: config.announcementBanner,
            evidenceMinWidthPx: config.evidenceMinWidthPx,
            evidenceMinHeightPx: config.evidenceMinHeightPx,
            evidenceMaxDarknessMean: config.evidenceMaxDarknessMean,
            evidenceMinContrastStdDev: config.evidenceMinContrastStdDev,
            evidenceMinBlurVariance: config.evidenceMinBlurVariance,
            evidenceDuplicateHammingMax: config.evidenceDuplicateHammingMax,
            evidenceStaleCaptureHours: config.evidenceStaleCaptureHours,
          }}
        />
      </div>
    </div>
  );
}
