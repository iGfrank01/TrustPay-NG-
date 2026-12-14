"use client";

import { useActionState } from "react";
import {
  postDisputeMessageAction,
  buyerMutualReleaseAction,
  sellerMutualRefundAction,
  type DisputeMessageState,
  type DisputeState,
} from "@/app/actions/escrow";
import { SubmitButton } from "@/components/SubmitButton";
import { WarningNotice } from "@/components/WarningNotice";
import { waLink } from "@/lib/whatsapp";

export interface DisputeMessageView {
  id: string;
  senderRole: string;
  senderName: string;
  message: string;
  evidenceUrl: string | null;
  createdAt: string;
}

const emptyMessageState: DisputeMessageState = {};
const emptySettlementState: DisputeState = {};

/**
 * Shared buyer<->seller dispute room: evidence + discussion thread, direct
 * call/WhatsApp contact, and a one-tap mutual-settlement action. Rendered on
 * both /pay/[reference] (viewerRole="BUYER") and the seller's order detail
 * (viewerRole="SELLER") against the same underlying dispute.
 */
export function DisputeRoom({
  reference,
  viewerRole,
  platformName,
  itemTitle,
  reasonLabel,
  description,
  evidenceUrls,
  messages,
  counterpartyName,
  counterpartyPhone,
}: {
  reference: string;
  viewerRole: "BUYER" | "SELLER";
  platformName: string;
  itemTitle: string;
  reasonLabel: string;
  description: string;
  evidenceUrls: string[];
  messages: DisputeMessageView[];
  counterpartyName: string;
  counterpartyPhone: string;
}) {
  const [messageState, messageAction] = useActionState(
    postDisputeMessageAction,
    emptyMessageState
  );
  const [settleState, settleAction] = useActionState(
    viewerRole === "BUYER" ? buyerMutualReleaseAction : sellerMutualRefundAction,
    emptySettlementState
  );

  const counterpartyLabel = viewerRole === "BUYER" ? "Seller" : "Buyer";
  const callUrl = `tel:${counterpartyPhone}`;
  const chatUrl = waLink(
    counterpartyPhone,
    `Hi ${counterpartyName}, let's sort out the dispute on "${itemTitle}" (${reference}) via ${platformName}.`
  );

  return (
    <div className="space-y-4 rounded-xl bg-rose-50/50 p-4 ring-1 ring-inset ring-rose-200">
      <div>
        <p className="text-sm font-semibold text-rose-800">
          Dispute: {reasonLabel}
        </p>
        <p className="mt-1 text-sm text-slate-700">{description}</p>
        {evidenceUrls.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {evidenceUrls.map((url) => (
              <a key={url} href={url} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt="Dispute evidence"
                  className="h-16 w-16 rounded-lg object-cover ring-1 ring-slate-200"
                />
              </a>
            ))}
          </div>
        )}
      </div>

      {messages.length > 0 && (
        <div className="max-h-64 space-y-2 overflow-y-auto rounded-lg bg-white p-3 ring-1 ring-slate-200">
          {messages.map((m) => (
            <div key={m.id} className="text-sm">
              <p className="font-medium text-slate-800">
                {m.senderName}{" "}
                <span className="font-normal text-slate-400">
                  ({m.senderRole === "ADMIN" ? "Admin" : m.senderRole === viewerRole ? "You" : counterpartyLabel})
                </span>
              </p>
              <p className="text-slate-600">{m.message}</p>
              {m.evidenceUrl && (
                <a href={m.evidenceUrl} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={m.evidenceUrl}
                    alt="Counter-evidence"
                    className="mt-1 h-16 w-16 rounded-lg object-cover ring-1 ring-slate-200"
                  />
                </a>
              )}
            </div>
          ))}
        </div>
      )}

      <form action={messageAction} className="space-y-2">
        <input type="hidden" name="reference" value={reference} />
        <input type="hidden" name="senderRole" value={viewerRole} />
        <textarea
          name="message"
          required
          rows={2}
          placeholder={`Message the ${counterpartyLabel.toLowerCase()}…`}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
        <input
          type="file"
          name="evidence"
          accept="image/*,video/mp4,video/quicktime"
          capture="environment"
          className="block w-full text-xs text-slate-600"
        />
        <p className="text-[11px] text-slate-500">
          Attach a real, live photo if you have counter-evidence — reused or
          screenshotted photos are rejected automatically.
        </p>
        {messageState.error && (
          <p className="text-xs text-rose-600">{messageState.error}</p>
        )}
        <SubmitButton pendingText="Sending…" variant="secondary">
          Send Message
        </SubmitButton>
      </form>

      <div className="grid grid-cols-2 gap-2">
        <a
          href={callUrl}
          className="rounded-lg px-3 py-2 text-center text-xs font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-white"
        >
          Call {counterpartyLabel}
        </a>
        <a
          href={chatUrl}
          target="_blank"
          rel="noreferrer"
          className="rounded-lg px-3 py-2 text-center text-xs font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-white"
        >
          Chat on WhatsApp
        </a>
      </div>

      <div className="space-y-2 border-t border-rose-200 pt-3">
        <p className="text-xs font-medium text-slate-600">
          Reached an understanding directly? Settle it here:
        </p>
        <form action={settleAction}>
          <input type="hidden" name="reference" value={reference} />
          {settleState.error && (
            <p className="mb-2 text-xs text-rose-600">{settleState.error}</p>
          )}
          <SubmitButton pendingText="Settling…" variant="primary">
            {viewerRole === "BUYER"
              ? "Agreement Reached — Close Dispute & Release Funds"
              : "Agreement Reached — Refund Buyer"}
          </SubmitButton>
        </form>
        <WarningNotice>
          {viewerRole === "BUYER"
            ? "Only do this if you're satisfied — once settled, funds are permanently released to the seller and this CANNOT be undone."
            : "Only do this if you agree the buyer should be refunded — once settled, this refund CANNOT be undone and you will not be paid for this order."}
        </WarningNotice>
      </div>
    </div>
  );
}
