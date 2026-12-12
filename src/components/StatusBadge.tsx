import type { EscrowStatus } from "@prisma/client";
import { STATUS_LABEL, STATUS_BADGE_CLASS } from "@/lib/status";

export function StatusBadge({ status }: { status: EscrowStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${STATUS_BADGE_CLASS[status]}`}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}
