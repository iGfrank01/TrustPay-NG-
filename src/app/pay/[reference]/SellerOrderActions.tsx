"use client";

import { useState } from "react";
import Link from "next/link";
import type { EscrowStatus } from "@prisma/client";
import { WarningNotice } from "@/components/WarningNotice";
import { ClaimReleaseButton } from "@/components/ClaimReleaseButton";
import { DisputeRoom, type DisputeMessageView } from "@/components/DisputeRoom";
import { DispatchForm } from "@/app/dashboard/seller/DispatchForm";
import { waLink, waShareLink } from "@/lib/whatsapp";
import { formatNaira } from "@/lib/money";

/**
 * Seller-side action panel for /pay/[reference] — shown instead of the
 * buyer-facing Tracker/CheckoutForm when the signed-in seller owns this
 * order (isSellerOwner). Mirrors the status-specific controls from the
 * seller dashboard's OrderCard, just always expanded on this dedicated page
 * rather than toggled inside a compact list row.
 */
export function SellerOrderActions({
  reference,
  status,
  title,
  totalPaid,
  buyerName,
  buyerPhone,
  buyerAuthorizedAt,
  deliveryOtp,
  dispatchProofUrl,
  dispatchProofUrls,
  dispatchVideoUrl,
  platformName,
  dispute,
}: {
  reference: string;
  status: EscrowStatus;
  title: string;
  totalPaid: string;
  buyerName: string | null;
  buyerPhone: string | null;
  buyerAuthorizedAt: string | null;
  deliveryOtp: string | null;
  dispatchProofUrl: string | null;
  dispatchProofUrls: string[];
  dispatchVideoUrl: string | null;
  platformName: string;
  dispute: {
    reasonLabel: string;
    description: string;
    evidenceUrls: string[];
    messages: DisputeMessageView[];
  } | null;
}) {
  const [copied, setCopied] = useState(false);
  const checkoutUrl = `${process.env.NEXT_PUBLIC_APP_URL ?? ""}/pay/${reference}`;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(checkoutUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const messageBuyerUrl = buyerPhone
    ? waLink(
        buyerPhone,
        `Hi${buyerName ? ` ${buyerName}` : ""}, checking in on your order "${title}" (${reference}) via ${platformName}.`
      )
    : null;

  const proofUrls = dispatchProofUrls.length > 0
    ? dispatchProofUrls
    : dispatchProofUrl
      ? [dispatchProofUrl]
      : [];

  const dispatchProofLinks = (proofUrls.length > 0 || dispatchVideoUrl) && (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
      {proofUrls.map((url, i) => (
        <a
          key={url}
          href={url}
          target="_blank"
          rel="noreferrer"
          className="text-xs text-slate-500 underline"
        >
          {proofUrls.length > 1 ? `Photo ${i + 1}` : "View Dispatch Proof"}
        </a>
      ))}
      {dispatchVideoUrl && (
        <a
          href={dispatchVideoUrl}
          target="_blank"
          rel="noreferrer"
          className="text-xs text-slate-500 underline"
        >
          View Video
        </a>
      )}
    </div>
  );

  return (
    <div className="space-y-3">
      {messageBuyerUrl && status !== "PENDING_PAYMENT" && (
        <a
          href={messageBuyerUrl}
          target="_blank"
          rel="noreferrer"
          className="block rounded-lg bg-brand px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-brand-dark"
        >
          Message Buyer on WhatsApp
        </a>
      )}

      {status === "PENDING_PAYMENT" && (
        <div className="space-y-1.5">
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-center text-xs text-slate-500 ring-1 ring-slate-200">
            Awaiting buyer payment. Share this checkout link to get paid.
          </p>
          <button
            type="button"
            onClick={handleCopy}
            className="w-full rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            {copied ? "Copied!" : "Copy Checkout Link"}
          </button>
          <a
            href={waShareLink(
              `Pay securely for "${title}" (${formatNaira(totalPaid)}) via escrow: ${checkoutUrl}`
            )}
            target="_blank"
            rel="noreferrer"
            className="block text-center text-xs text-slate-500 underline"
          >
            Share on WhatsApp
          </a>
        </div>
      )}

      {status === "FUNDED" && (
        <div className="space-y-1.5">
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-center text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
            Payment confirmed — ship the item and upload proof below.
          </p>
          <DispatchForm reference={reference} />
          <WarningNotice>
            Only mark an order as dispatched after handing the item to a
            rider or courier. Marking an unshipped order as dispatched
            violates {platformName} policy and will result in automatic
            refund and account suspension.
          </WarningNotice>
        </div>
      )}

      {status === "DISPATCHED" && (
        <div className="space-y-1.5">
          {buyerAuthorizedAt ? (
            <ClaimReleaseButton reference={reference} deliveryOtp={deliveryOtp} />
          ) : (
            <>
              <Link
                href={`/verify-delivery/${reference}`}
                className="block rounded-lg bg-emerald-600 px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Enter Buyer OTP / Complete Handover
              </Link>
              <p className="text-center text-xs text-slate-500">
                Awaiting buyer handover confirmation.
              </p>
            </>
          )}
          {dispatchProofLinks}
        </div>
      )}

      {status === "DELIVERED_PENDING" && (
        <div className="space-y-1.5">
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-center text-xs text-amber-700 ring-1 ring-amber-600/20">
            Buyer has the delivery code. Funds release automatically once
            they confirm, or the inspection window expires.
          </p>
          {dispatchProofLinks}
        </div>
      )}

      {status === "DISPUTED" && dispute && (
        <DisputeRoom
          reference={reference}
          viewerRole="SELLER"
          platformName={platformName}
          itemTitle={title}
          reasonLabel={dispute.reasonLabel}
          description={dispute.description}
          evidenceUrls={dispute.evidenceUrls}
          messages={dispute.messages}
          counterpartyName={buyerName || "Buyer"}
          counterpartyPhone={buyerPhone || ""}
        />
      )}

      {status === "COMPLETED" && (
        <p className="rounded-lg bg-emerald-600 px-3 py-2 text-center text-sm font-medium text-white">
          Funds released to your wallet — this order is complete.
        </p>
      )}

      {status === "REFUNDED" && (
        <p className="rounded-lg bg-slate-100 px-3 py-2 text-center text-sm text-slate-600 ring-1 ring-slate-300">
          This order was refunded to the buyer.
        </p>
      )}

      {status === "CANCELLED" && (
        <p className="rounded-lg bg-slate-100 px-3 py-2 text-center text-sm text-slate-500 ring-1 ring-slate-300">
          This order was cancelled.
        </p>
      )}
    </div>
  );
}
