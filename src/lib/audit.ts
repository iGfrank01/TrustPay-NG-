import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Records a before/after diff for an admin action (config edit, user
 * moderation, dispute resolution, payout approval). Called from inside the
 * same request as the action it logs — pass a $transaction client when the
 * action itself writes inside one, so the log can never exist without it.
 */
export async function logAdminAction(
  db: Db,
  input: {
    adminId: string;
    action: string;
    targetType: string;
    targetId?: string | null;
    previousValue?: unknown;
    newValue?: unknown;
    notes?: string | null;
  }
) {
  await db.adminAuditLog.create({
    data: {
      adminId: input.adminId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      previousValue: input.previousValue as Prisma.InputJsonValue | undefined,
      newValue: input.newValue as Prisma.InputJsonValue | undefined,
      notes: input.notes ?? null,
    },
  });
}
