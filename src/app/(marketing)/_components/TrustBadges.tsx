import { ShieldCheck, Lock, Landmark, Clock } from "lucide-react";

const BADGES = [
  { icon: ShieldCheck, label: "Funds Held in Escrow" },
  { icon: Lock, label: "Bank-Grade Encryption" },
  { icon: Landmark, label: "Payments Powered by Paystack" },
  { icon: Clock, label: "24-Hour Buyer Protection" },
];

export function TrustBadges() {
  return (
    <section className="border-y border-slate-100 bg-slate-50 py-10">
      <div className="mx-auto grid max-w-6xl grid-cols-2 gap-6 px-4 sm:grid-cols-4 sm:px-6">
        {BADGES.map((badge) => (
          <div
            key={badge.label}
            className="flex items-center gap-2 text-sm font-medium text-slate-600"
          >
            <badge.icon className="h-5 w-5 shrink-0 text-brand" />
            {badge.label}
          </div>
        ))}
      </div>
    </section>
  );
}
