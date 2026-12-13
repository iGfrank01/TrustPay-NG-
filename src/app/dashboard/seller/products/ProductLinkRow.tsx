"use client";

import { useActionState, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import {
  toggleProductLinkAction,
  updateAutoReplyRuleAction,
  type AutoReplyState,
} from "@/app/actions/productlinks";
import { formatNaira } from "@/lib/money";
import { SubmitButton } from "@/components/SubmitButton";

const initialAutoReplyState: AutoReplyState = {};

export function ProductLinkRow({
  link,
  autoReply,
  buyUrl,
}: {
  link: { id: string; slug: string; title: string; itemAmount: string; isActive: boolean; orderCount: number };
  autoReply: { replyText: string; dmText: string } | null;
  buyUrl: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const [autoReplyState, autoReplyAction] = useActionState(
    updateAutoReplyRuleAction,
    initialAutoReplyState
  );

  const handleCopy = async () => {
    await navigator.clipboard.writeText(buyUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{link.title}</p>
          <p className="text-sm text-slate-500">{formatNaira(link.itemAmount)}</p>
          <p className="mt-0.5 text-xs text-slate-400">{link.orderCount} orders started</p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${
            link.isActive
              ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20"
              : "bg-slate-100 text-slate-500 ring-slate-400/20"
          }`}
        >
          {link.isActive ? "Active" : "Paused"}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={handleCopy}
          className="rounded-lg bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-slate-100"
        >
          {copied ? "Copied!" : "Copy Buy Link"}
        </button>
        <form action={toggleProductLinkAction}>
          <input type="hidden" name="id" value={link.id} />
          <button
            type="submit"
            className="w-full rounded-lg bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-slate-100"
          >
            {link.isActive ? "Pause Link" : "Activate Link"}
          </button>
        </form>
      </div>

      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="mt-3 flex w-full items-center justify-between text-xs font-medium text-brand"
      >
        Comment Auto-Reply Settings
        {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
      </button>

      {expanded && autoReply && (
        <form action={autoReplyAction} className="mt-3 space-y-3 border-t border-slate-100 pt-3">
          <input type="hidden" name="productLinkId" value={link.id} />
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Public reply (when someone comments &ldquo;price&rdquo;, &ldquo;how much&rdquo;, etc.)
            </label>
            <input
              name="replyText"
              defaultValue={autoReply.replyText}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Private DM sent to them</label>
            <textarea
              name="dmText"
              rows={2}
              defaultValue={autoReply.dmText}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
            />
          </div>
          {autoReplyState.error && (
            <p className="text-xs text-rose-600">{autoReplyState.error}</p>
          )}
          {autoReplyState.success && (
            <p className="text-xs text-emerald-600">Saved.</p>
          )}
          <SubmitButton pendingText="Saving…" variant="secondary" className="text-xs">
            Save Auto-Reply
          </SubmitButton>
        </form>
      )}
    </div>
  );
}
