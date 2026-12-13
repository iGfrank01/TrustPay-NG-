"use client";

import { useEffect } from "react";

/** A single reload per tab session, so a genuinely repeating error never loops. */
function useStaleChunkRecovery(error: Error, storageKey: string) {
  useEffect(() => {
    console.error("[error boundary]", error);

    // The most common cause of a generic client crash right after we ship a
    // new version is a stale JS chunk reference left over from before the
    // deploy (the old asset hash no longer exists on the CDN). Recover
    // automatically with a single hard reload instead of leaving the user
    // stuck on a blank error page.
    const isStaleChunkError =
      /loading chunk|chunkloaderror|failed to fetch dynamically imported module/i.test(
        error.message
      );
    if (isStaleChunkError && !sessionStorage.getItem(storageKey)) {
      sessionStorage.setItem(storageKey, "1");
      window.location.reload();
    }
  }, [error, storageKey]);
}

export function ErrorRecovery({
  error,
  reset,
  storageKey,
  heading,
  backHref,
  backLabel,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  storageKey: string;
  heading: string;
  backHref: string;
  backLabel: string;
}) {
  useStaleChunkRecovery(error, storageKey);

  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-center gap-4 px-4 py-16 text-center">
      <p className="text-4xl">⚠️</p>
      <h1 className="text-lg font-semibold text-slate-900">{heading}</h1>
      <p className="text-sm text-slate-500">
        This usually clears up after a refresh — especially right after we
        ship an update.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => reset()}
          className="rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark"
        >
          Try Again
        </button>
        <a
          href={backHref}
          className="rounded-lg px-4 py-2.5 text-sm font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
        >
          {backLabel}
        </a>
      </div>
    </div>
  );
}
