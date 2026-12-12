import { redirect } from "next/navigation";
import { getCurrentAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { adminLogoutAction } from "@/app/actions/auth";
import { DisputeCard } from "./DisputeCard";
import { PayoutRequestCard } from "./PayoutRequestCard";

export default async function AdminDashboardPage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/admin/login");

  const disputed = await prisma.escrowTransaction.findMany({
    where: { status: "DISPUTED" },
    include: { dispute: true, seller: true },
    orderBy: { createdAt: "asc" },
  });

  const pendingPayouts = await prisma.payoutRequest.findMany({
    where: { status: "PENDING_MANUAL" },
    include: { seller: true },
    orderBy: { createdAt: "asc" },
  });

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Dispute Resolution
          </h1>
          <p className="text-sm text-slate-500">{admin.email}</p>
        </div>
        <form action={adminLogoutAction}>
          <button className="text-sm text-slate-500 underline hover:text-slate-700">
            Sign out
          </button>
        </form>
      </div>

      <div className="mt-8 space-y-4">
        {disputed.length === 0 && (
          <p className="text-sm text-slate-500">No open disputes.</p>
        )}
        {disputed.map((order) =>
          order.dispute ? (
            <DisputeCard
              key={order.id}
              reference={order.reference}
              title={order.title}
              itemAmount={order.itemAmount.toString()}
              deliveryFee={order.deliveryFee.toString()}
              sellerName={order.seller.businessName || order.seller.fullName}
              dispatchProofUrl={order.dispatchProofUrl}
              dispute={{
                reason: order.dispute.reason,
                description: order.dispute.description,
                evidenceUrls: order.dispute.evidenceUrls,
              }}
            />
          ) : null
        )}
      </div>

      <h2 className="mt-10 text-xl font-semibold text-slate-900">
        Pending Manual Payouts
      </h2>
      <div className="mt-4 space-y-4">
        {pendingPayouts.length === 0 && (
          <p className="text-sm text-slate-500">No pending manual payouts.</p>
        )}
        {pendingPayouts.map((payout) => (
          <PayoutRequestCard
            key={payout.id}
            id={payout.id}
            reference={payout.reference}
            amount={payout.amount.toString()}
            sellerName={payout.seller.businessName || payout.seller.fullName}
            reason={payout.reason}
            createdAt={payout.createdAt.toISOString()}
          />
        ))}
      </div>
    </div>
  );
}
