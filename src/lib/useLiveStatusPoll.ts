"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

const POLL_STATUSES = new Set([
  "PENDING_PAYMENT",
  "FUNDED",
  "DISPATCHED",
  "DISPUTED",
]);

/**
 * Keeps /pay/[reference] in sync with server-side state (webhook funding,
 * seller claiming funds, admin/mutual dispute resolution) without a manual
 * reload — refreshes the server component every `intervalMs` while the
 * order is in a non-final status, and stops automatically once it reaches
 * COMPLETED/REFUNDED/CANCELLED.
 */
export function useLiveStatusPoll(status: string, intervalMs = 5000) {
  const router = useRouter();

  useEffect(() => {
    if (!POLL_STATUSES.has(status)) return;
    const id = setInterval(() => router.refresh(), intervalMs);
    return () => clearInterval(id);
  }, [status, router, intervalMs]);
}
