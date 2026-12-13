import { redirect } from "next/navigation";
import { getCurrentSeller } from "@/lib/session";
import { getPlatformConfig } from "@/lib/config";
import { prisma } from "@/lib/prisma";
import { SellerShell } from "@/components/seller/SellerShell";

const ACTION_NEEDED_STATUSES = ["FUNDED", "DISPATCHED", "DISPUTED", "DELIVERED_PENDING"] as const;

export default async function SellerDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const seller = await getCurrentSeller();
  if (!seller) redirect("/login");

  const config = await getPlatformConfig();

  const [actionNeededCount, pendingPayoutsCount] = await Promise.all([
    prisma.escrowTransaction.count({
      where: { sellerId: seller.id, status: { in: [...ACTION_NEEDED_STATUSES] } },
    }),
    prisma.payoutRequest.count({
      where: { sellerId: seller.id, status: "PENDING_MANUAL" },
    }),
  ]);

  return (
    <SellerShell
      platformName={config.platformName}
      walletBalance={seller.walletBalance.toString()}
      badges={{ orders: actionNeededCount, payouts: pendingPayoutsCount }}
    >
      {children}
    </SellerShell>
  );
}
