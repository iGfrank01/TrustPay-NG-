"use client";

import { useActionState } from "react";
import {
  updatePlatformConfigAction,
  type ConfigState,
} from "@/app/actions/admin";
import { SubmitButton } from "@/components/SubmitButton";

export interface ConfigView {
  platformName: string;
  supportEmail: string;
  supportWhatsApp: string;
  escrowFeePercent: number;
  minEscrowFeeKobo: number;
  maxEscrowFeeKobo: number;
  minOrderAmountKobo: number;
  tier1MaxOrderNaira: number;
  tier2MaxOrderNaira: number;
  maxOrderAmountNaira: number;
  minWithdrawalKobo: number;
  autoReleaseHours: number;
  payoutSlaHours: number;
  allowNewSignups: boolean;
  requireSignupOtp: boolean;
  signupOtpExpiryMinutes: number;
  signupOtpResendCooldownSeconds: number;
  payoutsEnabled: boolean;
  requireBankVerification: boolean;
  allowDepositMode: boolean;
  defaultDepositPercent: number;
  announcementBanner: string | null;
  evidenceMinWidthPx: number;
  evidenceMinHeightPx: number;
  evidenceMaxDarknessMean: number;
  evidenceMinContrastStdDev: number;
  evidenceMinBlurVariance: number;
  evidenceDuplicateHammingMax: number;
  evidenceStaleCaptureHours: number;
}

const initial: ConfigState = {};

function Field({
  label,
  name,
  defaultValue,
  type = "text",
  step,
}: {
  label: string;
  name: string;
  defaultValue: string | number;
  type?: string;
  step?: string;
}) {
  return (
    <div>
      <label className="block text-xs font-medium text-slate-600">{label}</label>
      <input
        name={name}
        type={type}
        step={step}
        defaultValue={defaultValue}
        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
      />
    </div>
  );
}

function Toggle({
  label,
  name,
  defaultChecked,
}: {
  label: string;
  name: string;
  defaultChecked: boolean;
}) {
  return (
    <label className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
      <span className="text-slate-700">{label}</span>
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="h-4 w-4 rounded border-slate-300 text-brand focus:ring-brand"
      />
    </label>
  );
}

export function ConfigForm({ config }: { config: ConfigView }) {
  const [state, action] = useActionState(updatePlatformConfigAction, initial);

  return (
    <form action={action} className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Platform name" name="platformName" defaultValue={config.platformName} />
        <Field label="Support email" name="supportEmail" defaultValue={config.supportEmail} />
        <Field
          label="Support WhatsApp"
          name="supportWhatsApp"
          defaultValue={config.supportWhatsApp}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field
          label="Default escrow fee %"
          name="escrowFeePercent"
          type="number"
          step="0.1"
          defaultValue={config.escrowFeePercent}
        />
        <Field
          label="Min fee cap (kobo)"
          name="minEscrowFeeKobo"
          type="number"
          defaultValue={config.minEscrowFeeKobo}
        />
        <Field
          label="Max fee cap (kobo)"
          name="maxEscrowFeeKobo"
          type="number"
          defaultValue={config.maxEscrowFeeKobo}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field
          label="Min order amount (kobo)"
          name="minOrderAmountKobo"
          type="number"
          defaultValue={config.minOrderAmountKobo}
        />
        <Field
          label="Minimum withdrawal (kobo)"
          name="minWithdrawalKobo"
          type="number"
          defaultValue={config.minWithdrawalKobo}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field
          label="Tier 1 max order (₦)"
          name="tier1MaxOrderNaira"
          type="number"
          defaultValue={config.tier1MaxOrderNaira}
        />
        <Field
          label="Tier 2 max order (₦)"
          name="tier2MaxOrderNaira"
          type="number"
          defaultValue={config.tier2MaxOrderNaira}
        />
        <Field
          label="Tier 3 / max order amount (₦)"
          name="maxOrderAmountNaira"
          type="number"
          defaultValue={config.maxOrderAmountNaira}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Auto-release timer (hours)"
          name="autoReleaseHours"
          type="number"
          defaultValue={config.autoReleaseHours}
        />
        <Field
          label="Payout SLA (hours)"
          name="payoutSlaHours"
          type="number"
          defaultValue={config.payoutSlaHours}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Toggle label="New signups" name="allowNewSignups" defaultChecked={config.allowNewSignups} />
        <Toggle
          label="Require sign-up OTP verification"
          name="requireSignupOtp"
          defaultChecked={config.requireSignupOtp}
        />
        <Toggle label="Withdrawals enabled" name="payoutsEnabled" defaultChecked={config.payoutsEnabled} />
        <Toggle
          label="Require bank verification"
          name="requireBankVerification"
          defaultChecked={config.requireBankVerification}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Sign-up OTP expiry (minutes)"
          name="signupOtpExpiryMinutes"
          type="number"
          defaultValue={config.signupOtpExpiryMinutes}
        />
        <Field
          label="Sign-up OTP resend cooldown (seconds)"
          name="signupOtpResendCooldownSeconds"
          type="number"
          defaultValue={config.signupOtpResendCooldownSeconds}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Toggle
          label="Allow Commitment Deposit mode"
          name="allowDepositMode"
          defaultChecked={config.allowDepositMode}
        />
        <Field
          label="Default deposit %"
          name="defaultDepositPercent"
          type="number"
          defaultValue={config.defaultDepositPercent}
        />
      </div>

      <div>
        <h3 className="text-sm font-semibold text-slate-900">Photo-evidence quality checks</h3>
        <p className="mt-1 text-xs text-slate-500">
          Applied to dispatch, buyer-proof and dispute photos (not KYC documents) before they&apos;re
          accepted. See{" "}
          <code className="rounded bg-slate-100 px-1">src/lib/photoEvidence.ts</code>.
        </p>
        <div className="mt-3 grid gap-4 sm:grid-cols-3">
          <Field
            label="Min width (px)"
            name="evidenceMinWidthPx"
            type="number"
            defaultValue={config.evidenceMinWidthPx}
          />
          <Field
            label="Min height (px)"
            name="evidenceMinHeightPx"
            type="number"
            defaultValue={config.evidenceMinHeightPx}
          />
          <Field
            label="Max darkness mean (0-255)"
            name="evidenceMaxDarknessMean"
            type="number"
            defaultValue={config.evidenceMaxDarknessMean}
          />
          <Field
            label="Min contrast std-dev (0-255)"
            name="evidenceMinContrastStdDev"
            type="number"
            defaultValue={config.evidenceMinContrastStdDev}
          />
          <Field
            label="Min blur variance"
            name="evidenceMinBlurVariance"
            type="number"
            defaultValue={config.evidenceMinBlurVariance}
          />
          <Field
            label="Duplicate match distance (0-64)"
            name="evidenceDuplicateHammingMax"
            type="number"
            defaultValue={config.evidenceDuplicateHammingMax}
          />
          <Field
            label="Flag capture date older than (hours)"
            name="evidenceStaleCaptureHours"
            type="number"
            defaultValue={config.evidenceStaleCaptureHours}
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-slate-600">
          Announcement / maintenance banner
        </label>
        <textarea
          name="announcementBanner"
          rows={2}
          defaultValue={config.announcementBanner ?? ""}
          placeholder="Leave blank to hide the banner site-wide"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </div>

      {state.error && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {state.error}
        </p>
      )}
      {state.success && (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          Saved — changes are live immediately.
        </p>
      )}

      <SubmitButton pendingText="Saving…">Save Platform Config</SubmitButton>
    </form>
  );
}
