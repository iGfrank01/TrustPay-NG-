import { redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentSeller } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { logoutAction } from "@/app/actions/auth";
import { listBanks, type BankListItem } from "@/lib/paystack";
import { formatNaira } from "@/lib/money";
import { getPlatformConfig, resolveSellerFeePercent } from "@/lib/config";
import { StatusBadge } from "@/components/StatusBadge";
import { CreateLinkForm } from "./CreateLinkForm";
import { DispatchForm } from "./DispatchForm";
import { BankForm } from "./BankForm";

export default async function SellerDashboardPage() {
  const seller = await getCurrentSeller();
  if (!seller) redirect("/login");

  const config = await getPlatformConfig();
  const feeConfig = {
    feePercent: resolveSellerFeePercent(seller, config),
    minFeeKobo: config.minEscrowFeeKobo,
    maxFeeKobo: config.maxEscrowFeeKobo,
  };

  const orders = await prisma.escrowTransaction.findMany({
    where: { sellerId: seller.id },
    orderBy: { createdAt: "desc" },
  });

  let banks: BankListItem[] = [];
  try {
    banks = await listBanks();
  } catch {
    // Paystack key not configured yet — bank form will just show no options.
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <Link href="/" className="inline-block">
        {/* eslint-disable-next-line @next/next/no-img-element -- static vector logo, next/image's optimizer rejects SVG */}
        <img src="/logo.svg" alt={config.platformName} width={140} height={36} />
      </Link>

      <div className="mt-8 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            {seller.businessName || seller.fullName}
          </h1>
          <p className="text-sm text-slate-500">{seller.email}</p>
        </div>
        <form action={logoutAction}>
          <button className="text-sm text-slate-500 underline hover:text-slate-700">
            Sign out
          </button>
        </form>
      </div>

      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
          <h2 className="text-sm font-semibold text-slate-900">
            New Escrow Link
          </h2>
          <div className="mt-4">
            <CreateLinkForm feeConfig={feeConfig} />
          </div>
        </section>

        <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
          <h2 className="text-sm font-semibold text-slate-900">Payouts</h2>
          <div className="mt-4">
            <BankForm
              banks={banks}
              accountName={seller.accountName}
              walletBalance={seller.walletBalance.toString()}
              hasRecipient={Boolean(seller.paystackRecipientCode)}
              payoutSlaHours={config.payoutSlaHours}
            />
          </div>
        </section>
      </div>

      <section className="mt-8">
        <h2 className="text-sm font-semibold text-slate-900">Your Orders</h2>
        <div className="mt-4 space-y-3">
          {orders.length === 0 && (
            <p className="text-sm text-slate-500">
              No orders yet — create your first escrow link above.
            </p>
          )}
          {orders.map((order) => (
            <div
              key={order.id}
              className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5"
            >
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-slate-900">
                    {order.title}
                  </p>
                  <p className="text-xs text-slate-500">{order.reference}</p>
                </div>
                <div className="text-right">
                  <StatusBadge status={order.status} />
                  <p className="mt-1 text-sm font-medium text-slate-900">
                    {formatNaira(order.itemAmount.add(order.deliveryFee))}
                  </p>
                </div>
              </div>

              {order.status === "FUNDED" && (
                <DispatchForm reference={order.reference} />
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
