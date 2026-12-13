"use client";

import { ErrorRecovery } from "@/components/ErrorRecovery";

export default function SellerAccountError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <ErrorRecovery
      error={error}
      reset={reset}
      storageKey="tp_account_chunk_reload_once"
      heading="Something went wrong loading your account"
      backHref="/dashboard/seller"
      backLabel="Back to Dashboard"
    />
  );
}
