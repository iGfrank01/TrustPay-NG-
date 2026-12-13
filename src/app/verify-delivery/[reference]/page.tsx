import { notFound } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getPlatformConfig } from "@/lib/config";
import { OrderPageHeader } from "@/components/OrderPageHeader";
import { OrderPageFooterActions } from "@/components/OrderPageFooterActions";
import { OtpForm } from "./OtpForm";

export default async function VerifyDeliveryPage({
  params,
}: {
  params: Promise<{ reference: string }>;
}) {
  const { reference } = await params;

  const transaction = await prisma.escrowTransaction.findUnique({
    where: { reference },
    select: { reference: true, title: true, status: true },
  });

  if (!transaction) notFound();

  const config = await getPlatformConfig();

  return (
    <div className="mx-auto w-full max-w-sm pb-16">
      <OrderPageHeader platformName={config.platformName} />

      <div className="px-4 py-10">
        <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
          <h1 className="text-lg font-semibold text-slate-900">
            Confirm Delivery
          </h1>
          <p className="mt-1 text-sm text-slate-500">{transaction.title}</p>

          {transaction.status === "DISPATCHED" ? (
            <div className="mt-6">
              <OtpForm
                reference={transaction.reference}
                autoReleaseHours={config.autoReleaseHours}
              />
            </div>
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
              <Link
                href="/dashboard/seller"
                className="block rounded-lg px-4 py-2.5 text-center text-sm font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
              >
                Back to Seller Dashboard
              </Link>
            </div>
          ) : (
            <p className="mt-6 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-500">
              This order isn&apos;t awaiting delivery confirmation right now.
            </p>
          )}
        </div>

        <OrderPageFooterActions reference={transaction.reference} variant="verify" />
      </div>
    </div>
  );
}
