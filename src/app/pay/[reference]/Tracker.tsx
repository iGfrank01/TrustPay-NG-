"use client";

import { useActionState, useEffect, useState } from "react";
import type { EscrowStatus } from "@prisma/client";
import { confirmAndReleaseAction, type ReleaseState } from "@/app/actions/escrow";
import { SubmitButton } from "@/components/SubmitButton";
import { ESCROW_STEPS, STATUS_LABEL } from "@/lib/status";
import { ReportProblemModal } from "./ReportProblemModal";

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
}: {
  reference: string;
  status: EscrowStatus;
  deliveryOtp: string | null;
  autoReleaseAt: string | null;
  platformName: string;
}) {
  const [state, formAction] = useActionState(
    confirmAndReleaseAction,
    initialState
  );
  const { label: countdown, expired } = useCountdown(
    status === "DELIVERED_PENDING" ? autoReleaseAt : null
  );

  const currentStepIndex = ESCROW_STEPS.indexOf(status);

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
        {STATUS_LABEL[status]}
      </p>

      {(status === "FUNDED" || status === "DISPATCHED") && deliveryOtp && (
        <div className="rounded-xl bg-amber-50 p-4 text-center ring-1 ring-amber-600/20">
          <p className="text-xs text-amber-700">
            Give this code to the rider only when your item arrives
          </p>
          <p className="mt-1 text-2xl font-bold tracking-widest text-amber-900">
            {deliveryOtp}
          </p>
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
          {!expired && (
            <ReportProblemModal reference={reference} platformName={platformName} />
          )}
        </div>
      )}

      {status === "COMPLETED" && (
        <p className="text-center text-sm text-emerald-700">
          Delivery confirmed — funds released to the seller. Thank you for
          using {platformName}.
        </p>
      )}

      {status === "DISPUTED" && (
        <p className="text-center text-sm text-rose-600">
          Funds are frozen while a {platformName} admin reviews your report.
          We&apos;ll update this page once it&apos;s resolved.
        </p>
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
