import type { LucideIcon } from "lucide-react";

const KPI_COLOR = {
  indigo: "bg-indigo-50 text-indigo-600",
  emerald: "bg-emerald-50 text-emerald-600",
  amber: "bg-amber-50 text-amber-600",
  blue: "bg-blue-50 text-blue-600",
  rose: "bg-rose-50 text-rose-600",
} as const;

export function Kpi({
  label,
  value,
  icon: Icon,
  color,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  color: keyof typeof KPI_COLOR;
}) {
  return (
    <div className="rounded-xl bg-white p-3.5 shadow-sm ring-1 ring-slate-900/5 sm:p-4">
      <div className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${KPI_COLOR[color]}`}>
        <Icon className="h-4 w-4" />
      </div>
      <p className="mt-2 truncate text-[11px] font-medium uppercase tracking-wide text-slate-400">
        {label}
      </p>
      {/* tabular-nums + a responsive, un-truncated size so a large Naira
          figure (e.g. ₦68,400,000.00) never gets clipped with "…" on
          narrow phones — it wraps instead. */}
      <p className="mt-0.5 break-words text-base font-bold tabular-nums text-slate-900 sm:text-xl">
        {value}
      </p>
    </div>
  );
}
