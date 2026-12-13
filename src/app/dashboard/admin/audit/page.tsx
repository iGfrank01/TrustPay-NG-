import { prisma } from "@/lib/prisma";

export default async function AdminAuditPage() {
  const auditLogs = await prisma.adminAuditLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  const adminIds = Array.from(new Set(auditLogs.map((l) => l.adminId)));
  const adminUsers = await prisma.user.findMany({
    where: { id: { in: adminIds } },
    select: { id: true, email: true },
  });
  const adminEmailById = new Map(adminUsers.map((a) => [a.id, a.email]));

  return (
    <div className="mx-auto w-full max-w-4xl">
      <h1 className="text-xl font-semibold text-slate-900">Security Audit Log</h1>
      <div className="mt-4 space-y-2">
        {auditLogs.length === 0 && (
          <p className="text-sm text-slate-500">No admin actions recorded yet.</p>
        )}
        {auditLogs.map((log) => (
          <div
            key={log.id}
            className="rounded-2xl bg-white p-4 text-xs shadow-sm ring-1 ring-slate-900/5"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900">{log.action}</span>
              <span className="text-slate-400">
                {new Date(log.createdAt).toLocaleString("en-NG")}
              </span>
            </div>
            <p className="mt-1 text-slate-500">
              {adminEmailById.get(log.adminId) ?? log.adminId} · {log.targetType}
              {log.targetId ? ` (${log.targetId})` : ""}
            </p>
            {log.notes && <p className="mt-1 text-slate-600">{log.notes}</p>}
            {(log.previousValue != null || log.newValue != null) && (
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <pre className="overflow-x-auto rounded-lg bg-rose-50/60 p-2 text-[11px] text-rose-700">
                  {JSON.stringify(log.previousValue, null, 2)}
                </pre>
                <pre className="overflow-x-auto rounded-lg bg-emerald-50/60 p-2 text-[11px] text-emerald-700">
                  {JSON.stringify(log.newValue, null, 2)}
                </pre>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
