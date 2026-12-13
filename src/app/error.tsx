"use client";

import { ErrorRecovery } from "@/components/ErrorRecovery";

export default function RootError({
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
      storageKey="tp_root_chunk_reload_once"
      heading="Something went wrong"
      backHref="/"
      backLabel="Back to Homepage"
    />
  );
}
