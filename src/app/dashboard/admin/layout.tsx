import { redirect } from "next/navigation";
import { getCurrentAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getPlatformConfig } from "@/lib/config";
import { AdminShell } from "@/components/admin/AdminShell";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/admin/login");

  const config = await getPlatformConfig();

  const [openDisputeCount, pendingPayoutCount, userCount, pendingKycCount] = await Promise.all([
    prisma.dispute.count({ where: { status: "OPEN" } }),
    prisma.payoutRequest.count({ where: { status: "PENDING_MANUAL" } }),
    prisma.user.count({ where: { role: { in: ["SELLER", "BUYER"] } } }),
    prisma.user.count({ where: { kycStatus: "PENDING" } }),
  ]);

  return (
    <AdminShell
      platformName={config.platformName}
      adminEmail={admin.email}
      badges={{
        overview: openDisputeCount + pendingPayoutCount + pendingKycCount,
        users: userCount,
      }}
    >
      {children}
    </AdminShell>
  );
}
