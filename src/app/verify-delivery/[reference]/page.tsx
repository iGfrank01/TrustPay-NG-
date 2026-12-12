import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getPlatformConfig } from "@/lib/config";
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
    <div className="mx-auto w-full max-w-sm px-4 py-16">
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
        ) : (
          <p className="mt-6 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-500">
            This order isn&apos;t awaiting delivery confirmation right now.
          </p>
        )}
      </div>
    </div>
  );
}
