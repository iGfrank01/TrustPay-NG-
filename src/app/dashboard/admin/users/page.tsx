import { prisma } from "@/lib/prisma";
import { UsersList, type UserListItem } from "./UsersList";

export default async function AdminUsersPage() {
  const users = await prisma.user.findMany({
    where: { role: { in: ["SELLER", "BUYER"] } },
    orderBy: { createdAt: "desc" },
  });

  const transactions = await prisma.escrowTransaction.findMany({
    select: { sellerId: true, buyerId: true, dispute: { select: { id: true } } },
  });

  const salesCountByUser = new Map<string, number>();
  const purchasesCountByUser = new Map<string, number>();
  const disputeCountByUser = new Map<string, number>();
  for (const t of transactions) {
    salesCountByUser.set(t.sellerId, (salesCountByUser.get(t.sellerId) ?? 0) + 1);
    if (t.buyerId) {
      purchasesCountByUser.set(t.buyerId, (purchasesCountByUser.get(t.buyerId) ?? 0) + 1);
    }
    if (t.dispute) {
      disputeCountByUser.set(t.sellerId, (disputeCountByUser.get(t.sellerId) ?? 0) + 1);
      if (t.buyerId) {
        disputeCountByUser.set(t.buyerId, (disputeCountByUser.get(t.buyerId) ?? 0) + 1);
      }
    }
  }

  const items: UserListItem[] = users.map((u) => ({
    id: u.id,
    fullName: u.fullName,
    businessName: u.businessName,
    email: u.email,
    phone: u.phone,
    role: u.role,
    walletBalance: u.walletBalance.toString(),
    isSuspended: u.isSuspended,
    isVerifiedVendor: u.isVerifiedVendor,
    customFeePercent: u.customFeePercent,
    orderCount: (salesCountByUser.get(u.id) ?? 0) + (purchasesCountByUser.get(u.id) ?? 0),
    disputeCount: disputeCountByUser.get(u.id) ?? 0,
  }));

  return (
    <div className="mx-auto w-full max-w-5xl">
      <h1 className="text-xl font-semibold text-slate-900">Users & Controls</h1>
      <div className="mt-4">
        <UsersList users={items} />
      </div>
    </div>
  );
}
