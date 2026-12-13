import { redirect } from "next/navigation";
import { getCurrentSeller } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { listBanks, type BankListItem } from "@/lib/paystack";
import { getPlatformConfig } from "@/lib/config";
import { formatNaira } from "@/lib/money";
import { BankForm } from "../BankForm";

const REFERENCE_FROM_DESCRIPTION = /\(([\w-]+)\)$/;

export default async function SellerPayoutsPage() {
  const seller = await getCurrentSeller();
  if (!seller) redirect("/login");

  const config = await getPlatformConfig();

  let banks: BankListItem[] = [];
  try {
    banks = await listBanks();
  } catch {
    // Paystack key not configured yet — bank form will just show no options.
  }

  const withdrawals = await prisma.ledgerEntry.findMany({
    where: { userId: seller.id, type: "DEBIT", description: { startsWith: "Withdrawal to" } },
    orderBy: { createdAt: "desc" },
    take: 15,
  });

  const refs = withdrawals
    .map((w) => w.description.match(REFERENCE_FROM_DESCRIPTION)?.[1])
    .filter((r): r is string => Boolean(r));

  const payoutRequests = refs.length
    ? await prisma.payoutRequest.findMany({ where: { reference: { in: refs } } })
    : [];
  const statusByRef = new Map(payoutRequests.map((p) => [p.reference, p.status]));

  return (
    <div className="mx-auto w-full max-w-md space-y-6">
      <h1 className="text-xl font-semibold text-slate-900">Payouts & Bank Account</h1>

      <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
        <BankForm
          banks={banks}
          accountName={seller.accountName}
          walletBalance={seller.walletBalance.toString()}
          hasRecipient={Boolean(seller.paystackRecipientCode)}
          payoutSlaHours={config.payoutSlaHours}
        />
      </section>

      <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
        <h2 className="text-sm font-semibold text-slate-900">Withdrawal History</h2>
        <div className="mt-3 space-y-2">
          {withdrawals.length === 0 ? (
            <p className="text-sm text-slate-500">No withdrawals yet.</p>
          ) : (
            withdrawals.map((w) => {
              const ref = w.description.match(REFERENCE_FROM_DESCRIPTION)?.[1];
              const status = ref ? statusByRef.get(ref) : undefined;
              const pending = status === "PENDING_MANUAL";
              return (
                <div
                  key={w.id}
                  className="flex items-center justify-between border-b border-slate-100 pb-2 text-sm last:border-0"
                >
                  <div>
                    <p className="font-medium text-slate-900">{formatNaira(w.amount)}</p>
                    <p className="text-xs text-slate-500">
                      {new Date(w.createdAt).toLocaleString("en-NG")}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                      pending
                        ? "bg-amber-50 text-amber-700"
                        : "bg-emerald-50 text-emerald-700"
                    }`}
                  >
                    {pending ? "Pending" : "Paid"}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
