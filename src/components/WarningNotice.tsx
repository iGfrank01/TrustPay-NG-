import type { ReactNode } from "react";

/** High-contrast amber notice for an action that cannot be undone once taken. */
export function WarningNotice({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-600/30">
      ⚠️ {children}
    </p>
  );
}
