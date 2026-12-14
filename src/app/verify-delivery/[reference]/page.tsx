import { notFound } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getPlatformConfig } from "@/lib/config";
import { getCurrentSeller } from "@/lib/session";
import { decryptSecret } from "@/lib/secretCodec";
import { OrderPageHeader } from "@/components/OrderPageHeader";
import { OtpForm } from "./OtpForm";
import { ClaimReleaseForm } from "./ClaimReleaseForm";

export default async function VerifyDeliveryPage({
  params,
}: {
  params: Promise<{ reference: string }>;
}) {
  const { reference } = await params;

  const [transaction, seller] = await Promise.all([
    prisma.escrowTransaction.findUnique({
      where: { reference },
      select: {
        reference: true,
        title: true,
        status: true,
        sellerId: true,
        buyerAuthorizedAt: true,
        deliveryOtpEncrypted: true,
      },
    }),
    getCurrentSeller(),
  ]);

  if (!transaction) notFound();

  const config = await getPlatformConfig();
  const isOwningSeller = seller?.id === transaction.sellerId;

  return (
    <div className="mx-auto w-full max-w-sm pb-16">
      <OrderPageHeader platformName={config.platformName} />

      <div className="px-4 py-10">
        <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
          <h1 className="text-lg font-semibold text-slate-900">
            Confirm Delivery
          </h1>
          <p className="mt-1 text-sm text-slate-500">{transaction.title}</p>

          {transaction.status === "DISPATCHED" &&
          transaction.buyerAuthorizedAt &&
          isOwningSeller ? (
            <div className="mt-6">
              <ClaimReleaseForm
                reference={transaction.reference}
                deliveryOtp={decryptSecret(transaction.deliveryOtpEncrypted)}
              />
            </div>
          ) : transaction.status === "DISPATCHED" ? (
            <div className="mt-6">
              <OtpForm
                reference={transaction.reference}
                autoReleaseHours={config.autoReleaseHours}
              />
            </div>
          ) : transaction.status === "DELIVERED_PENDING" ? (
            <p className="mt-6 rounded-lg bg-amber-50 px-3 py-2.5 text-center text-sm text-amber-700 ring-1 ring-inset ring-amber-600/20">
              Inspection window active — the buyer already entered their code.
              Funds release automatically once they confirm or the timer
              expires.
            </p>
          ) : transaction.status === "COMPLETED" ? (
            <div className="mt-6 space-y-3">
              <p className="rounded-lg bg-emerald-50 px-3 py-2.5 text-center text-sm font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                Delivery Already Confirmed ✓
              </p>
              <Link
                href={`/pay/${transaction.reference}`}
                className="block rounded-lg bg-brand px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-brand-dark"
              >
                View Official Receipt
              </Link>
            </div>
          ) : transaction.status === "DISPUTED" ? (
            <p className="mt-6 rounded-lg bg-rose-50 px-3 py-2.5 text-center text-sm text-rose-700 ring-1 ring-inset ring-rose-600/20">
              This order is under dispute review by an admin. Funds are
              frozen until it&apos;s resolved.
            </p>
          ) : transaction.status === "REFUNDED" ? (
            <p className="mt-6 rounded-lg bg-slate-50 px-3 py-2.5 text-center text-sm text-slate-600">
              This order was refunded to the buyer.
            </p>
          ) : (
            <p className="mt-6 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-500">
              This order isn&apos;t awaiting delivery confirmation right now.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
