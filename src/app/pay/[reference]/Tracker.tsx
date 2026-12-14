"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import type { EscrowStatus } from "@prisma/client";
import {
  confirmAndReleaseAction,
  resendDeliveryOtpAction,
  type ReleaseState,
  type VerifyOtpState,
} from "@/app/actions/escrow";
import { SubmitButton } from "@/components/SubmitButton";
import { WarningNotice } from "@/components/WarningNotice";
import { ESCROW_STEPS, STATUS_LABEL } from "@/lib/status";
import { waLink } from "@/lib/whatsapp";
import { formatNaira, koboToNaira } from "@/lib/money";
import { useLiveStatusPoll } from "@/lib/useLiveStatusPoll";
import { DisputeRoom, type DisputeMessageView } from "@/components/DisputeRoom";
import { ReportProblemModal } from "./ReportProblemModal";
import { OfficialReceipt } from "./OfficialReceipt";
import { BuyerHandoverCard } from "./BuyerHandoverCard";

const initialState: ReleaseState = {};

function useCountdown(target: string | null) {
  const [label, setLabel] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    if (!target) return;
    const targetMs = new Date(target).getTime();

    const tick = () => {
      const diff = targetMs - Date.now();
      if (diff <= 0) {
        setLabel("any moment now");
        setExpired(true);
        return;
      }
      const hours = Math.floor(diff / (1000 * 60 * 60));
      const minutes = Math.floor((diff / (1000 * 60)) % 60);
      setLabel(`${hours}h ${minutes}m`);
    };

    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, [target]);

  return { label, expired };
}

export function Tracker({
  reference,
  status,
  deliveryOtp,
  autoReleaseAt,
  platformName,
  title,
  sellerName,
  sellerPhone,
  supportWhatsApp,
  supportEmail,
  totalPaid,
  completedAt,
  buyerName,
  escrowFee,
  payout,
  receiptUrl,
  buyerAuthorizedAt,
  paymentMode,
  upfrontAmountKobo,
  balanceOnDeliveryKobo,
  dispute,
}: {
  reference: string;
  status: EscrowStatus;
  deliveryOtp: string | null;
  autoReleaseAt: string | null;
  platformName: string;
  title: string;
  sellerName: string;
  sellerPhone: string;
  supportWhatsApp: string;
  supportEmail: string;
  totalPaid: string;
  completedAt: string | null;
  buyerName: string;
  escrowFee: string;
  payout: string;
  receiptUrl: string;
  buyerAuthorizedAt: string | null;
  paymentMode: string;
  upfrontAmountKobo: number | null;
  balanceOnDeliveryKobo: number | null;
  dispute: {
    reasonLabel: string;
    description: string;
    evidenceUrls: string[];
    messages: DisputeMessageView[];
  } | null;
}) {
  const [state, formAction] = useActionState(
    confirmAndReleaseAction,
    initialState
  );
  const [resendState, resendAction] = useActionState(
    resendDeliveryOtpAction,
    {} as VerifyOtpState
  );
  const [showManualOtp, setShowManualOtp] = useState(false);
  const { label: countdown, expired } = useCountdown(
    status === "DELIVERED_PENDING" ? autoReleaseAt : null
  );
  const isAuthorized = Boolean(buyerAuthorizedAt);
  useLiveStatusPoll(status);

  // The 1-tap buyer<->seller handshake skips DELIVERED_PENDING entirely in
  // the real state machine, so once authorized we visually borrow that
  // step's position (not the real enum value) to show real progress instead
  // of looking stuck at step 3 while the seller hasn't claimed yet.
  const currentStepIndex =
    status === "DISPATCHED" && isAuthorized
      ? ESCROW_STEPS.indexOf("DELIVERED_PENDING")
      : ESCROW_STEPS.indexOf(status);
  const stepLabel =
    status === "DISPATCHED" && isAuthorized
      ? "Handover Authorized — Awaiting Seller Claim"
      : STATUS_LABEL[status];

  const messageSellerUrl = waLink(
    sellerPhone,
    `Hi ${sellerName}, checking in on my order "${title}" (${reference}) via ${platformName}.`
  );
  const reportIssueUrl = supportWhatsApp
    ? waLink(
        supportWhatsApp,
        `Hi, I need help with my ${platformName} order ${reference} ("${title}").`
      )
    : `mailto:${supportEmail}?subject=${encodeURIComponent(
        `Help with ${platformName} order ${reference}`
      )}`;

  return (
    <div className="space-y-6">
      <ol className="flex items-center">
        {ESCROW_STEPS.map((step, i) => (
          <li key={step} className="flex flex-1 items-center last:flex-none">
            <div
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                i <= currentStepIndex
                  ? "bg-brand text-white"
                  : "bg-slate-200 text-slate-500"
              }`}
            >
              {i + 1}
            </div>
            {i < ESCROW_STEPS.length - 1 && (
              <div
                className={`h-0.5 flex-1 ${
                  i < currentStepIndex ? "bg-brand" : "bg-slate-200"
                }`}
              />
            )}
          </li>
        ))}
      </ol>
      <p className="text-center text-sm font-medium text-slate-700">
        {stepLabel}
      </p>

      {paymentMode === "DEPOSIT" &&
        upfrontAmountKobo != null &&
        balanceOnDeliveryKobo != null &&
        status !== "COMPLETED" && (
          <div className="rounded-xl bg-amber-50 p-3 text-sm ring-1 ring-amber-600/20">
            <div className="flex justify-between text-amber-800">
              <span>Paid into Escrow Upfront</span>
              <span className="font-semibold">{formatNaira(koboToNaira(upfrontAmountKobo))}</span>
            </div>
            <div className="mt-1 flex justify-between text-amber-800">
              <span>Balance Payable on Delivery</span>
              <span className="font-semibold">
                {formatNaira(koboToNaira(balanceOnDeliveryKobo))}
              </span>
            </div>
          </div>
        )}

      {status === "FUNDED" && (
        <div className="rounded-xl bg-slate-50 p-4 text-center ring-1 ring-slate-200">
          <p className="text-xs text-slate-500">
            Seller is preparing your order. Your secret 4-digit delivery code
            will unlock here as soon as the seller uploads dispatch proof.
          </p>
        </div>
      )}

      {status === "DISPATCHED" && deliveryOtp && (
        <div className="rounded-xl bg-amber-50 p-4 text-center ring-1 ring-amber-600/20">
          <p className="mt-1 text-2xl font-bold tracking-widest text-amber-900">
            {deliveryOtp}
          </p>
          <p className="mt-2 text-xs text-amber-700">
            Inspect your item when it arrives. Only share this code with the
            rider/seller once satisfied — entering this code releases your
            payment permanently.
          </p>
        </div>
      )}

      {status === "DISPATCHED" && !deliveryOtp && (
        <div className="rounded-xl bg-rose-50 p-4 text-center ring-1 ring-rose-600/20">
          <p className="text-xs text-rose-700">
            Your delivery code was voided after too many wrong attempts.
            Request a fresh one before handover.
          </p>
          <form action={resendAction} className="mt-2">
            <input type="hidden" name="reference" value={reference} />
            <SubmitButton pendingText="Sending…" className="w-full">
              Request a New Code
            </SubmitButton>
          </form>
          {resendState.error && (
            <p className="mt-2 text-xs text-rose-700">{resendState.error}</p>
          )}
          {resendState.success && (
            <p className="mt-2 text-xs text-emerald-700">
              A new code has been sent to your phone.
            </p>
          )}
        </div>
      )}

      {status === "FUNDED" && (
        <div className="space-y-2">
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-center text-sm text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
            Seller has been notified to dispatch your item.
          </p>
          <a
            href={messageSellerUrl}
            target="_blank"
            rel="noreferrer"
            className="block rounded-lg bg-brand px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Message Seller on WhatsApp
          </a>
          <ReportProblemModal reference={reference} platformName={platformName} />
        </div>
      )}

      {status === "DISPATCHED" && !isAuthorized && (
        <div className="space-y-2">
          <BuyerHandoverCard reference={reference} deliveryOtp={deliveryOtp} />

          <button
            type="button"
            onClick={() => setShowManualOtp((v) => !v)}
            className="block w-full text-center text-xs text-slate-500 underline"
          >
            Dispatch rider here offline? Enter 4-digit OTP manually
          </button>
          {showManualOtp && (
            <Link
              href={`/verify-delivery/${reference}`}
              className="block rounded-lg px-4 py-2.5 text-center text-sm font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
            >
              Rider / Seller OTP Handover Screen
            </Link>
          )}

          <ReportProblemModal reference={reference} platformName={platformName} />
        </div>
      )}

      {status === "DISPATCHED" && isAuthorized && (
        <div className="space-y-2">
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-center text-sm text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
            ✓ You&apos;ve authorized release — the seller can now claim the
            funds.
          </p>
          <ReportProblemModal reference={reference} platformName={platformName} />
        </div>
      )}

      {status === "DELIVERED_PENDING" && (
        <div className="space-y-3">
          <p className="text-center text-sm text-slate-500">
            Funds release automatically in {countdown ?? "…"} unless you
            report a problem.
          </p>
          <form action={formAction}>
            <input type="hidden" name="reference" value={reference} />
            {state.error && (
              <p className="mb-2 text-sm text-rose-600">{state.error}</p>
            )}
            <SubmitButton pendingText="Releasing…">
              Confirm Item &amp; Release Funds
            </SubmitButton>
          </form>
          <WarningNotice>
            Warning: Only confirm delivery after inspecting your item. Once
            confirmed, funds are permanently released to the seller and this
            action CANNOT be undone.
          </WarningNotice>
          {!expired && (
            <ReportProblemModal reference={reference} platformName={platformName} />
          )}
        </div>
      )}

      {status === "COMPLETED" && (
        <div className="space-y-3">
          <p className="text-center text-sm text-emerald-700">
            Delivery confirmed — funds released to the seller. Thank you for
            using {platformName}.
          </p>
          <OfficialReceipt
            reference={reference}
            title={title}
            sellerName={sellerName}
            buyerName={buyerName}
            totalPaid={totalPaid}
            escrowFee={escrowFee}
            payout={payout}
            completedAt={completedAt}
            platformName={platformName}
            receiptUrl={receiptUrl}
            paymentMode={paymentMode}
            upfrontAmountFormatted={
              upfrontAmountKobo != null ? formatNaira(koboToNaira(upfrontAmountKobo)) : undefined
            }
            balanceOnDeliveryFormatted={
              balanceOnDeliveryKobo != null
                ? formatNaira(koboToNaira(balanceOnDeliveryKobo))
                : undefined
            }
          />
        </div>
      )}

      {status === "DISPUTED" && (
        <div className="space-y-3">
          <p className="text-center text-xs text-rose-600">
            Funds are frozen. Try to reach an agreement with the {sellerName} below — or
            an admin will review once needed.
          </p>
          {dispute && (
            <DisputeRoom
              reference={reference}
              viewerRole="BUYER"
              platformName={platformName}
              itemTitle={title}
              reasonLabel={dispute.reasonLabel}
              description={dispute.description}
              evidenceUrls={dispute.evidenceUrls}
              messages={dispute.messages}
              counterpartyName={sellerName}
              counterpartyPhone={sellerPhone}
            />
          )}
          <a
            href={reportIssueUrl}
            target="_blank"
            rel="noreferrer"
            className="block text-center text-xs text-slate-500 underline"
          >
            Still stuck? Contact {platformName} support directly
          </a>
        </div>
      )}

      {status === "REFUNDED" && (
        <p className="text-center text-sm text-slate-600">
          This dispute was resolved in your favor — your payment has been
          refunded.
        </p>
      )}
    </div>
  );
}
