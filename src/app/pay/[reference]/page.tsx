import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { formatNaira, koboToNaira } from "@/lib/money";
import { splitFee } from "@/lib/escrow";
import { StatusBadge } from "@/components/StatusBadge";
import { verifyPaymentOnRedirect } from "@/lib/verify-redirect";
import { getPlatformConfig } from "@/lib/config";
import { getAppOrigin } from "@/lib/url";
import { listBanks, type BankListItem } from "@/lib/paystack";
import { OrderPageHeader } from "@/components/OrderPageHeader";
import { SellerConversionCard } from "@/components/SellerConversionCard";
import { DISPUTE_REASON_LABEL, type DisputeReason } from "@/lib/status";
import { CheckoutForm } from "./CheckoutForm";
import { Tracker } from "./Tracker";
import { SellerTrustBadge } from "./SellerTrustBadge";

export default async function PayPage({
  params,
  searchParams,
}: {
  params: Promise<{ reference: string }>;
  searchParams: Promise<{ trxref?: string; reference?: string }>;
}) {
  const { reference } = await params;
  const sp = await searchParams;

  let transaction = await prisma.escrowTransaction.findUnique({
    where: { reference },
    include: {
      seller: true,
      dispute: { include: { messages: { orderBy: { createdAt: "asc" } } } },
    },
  });

  if (!transaction) notFound();

  const config = await getPlatformConfig();

  // Paystack redirects the buyer back here (?trxref=...&reference=...) the
  // instant checkout succeeds, often before the webhook arrives — confirm
  // and fund it ourselves rather than leave the buyer stuck on the checkout
  // form until the webhook eventually shows up.
  if (transaction.status === "PENDING_PAYMENT" && (sp.trxref || sp.reference)) {
    transaction = await verifyPaymentOnRedirect(transaction);
  }

  const totalDue = transaction.itemAmount.add(transaction.deliveryFee);

  const [completedCount, disputeCount, appOrigin] = await Promise.all([
    prisma.escrowTransaction.count({
      where: { sellerId: transaction.seller.id, status: "COMPLETED" },
    }),
    prisma.dispute.count({
      where: { transaction: { sellerId: transaction.seller.id } },
    }),
    getAppOrigin(),
  ]);

  let banks: BankListItem[] = [];
  if (transaction.status === "PENDING_PAYMENT") {
    try {
      banks = await listBanks();
    } catch {
      // Paystack key not configured yet — checkout form will just show no options.
    }
  }

  const { sellerShare } = splitFee(transaction.escrowFee, transaction.feePayer);
  const isDeposit = transaction.paymentMode === "DEPOSIT";
  const escrowedItemAmount = isDeposit
    ? transaction.itemAmount.mul(transaction.depositPercent).div(100)
    : transaction.itemAmount;
  const payout = escrowedItemAmount.add(transaction.deliveryFee).sub(sellerShare);
  const balanceOnDelivery =
    transaction.balanceOnDeliveryKobo != null
      ? koboToNaira(transaction.balanceOnDeliveryKobo)
      : null;

  return (
    <div className="mx-auto w-full max-w-md pb-10">
      <OrderPageHeader platformName={config.platformName} ownerId={transaction.sellerId} />

      <div className="px-4 py-6">
      <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-emerald-700">
              Escrow Protected
            </p>
            <h1 className="mt-1 text-lg font-semibold text-slate-900">
              {transaction.title}
            </h1>
            <p className="text-sm text-slate-500">
              Sold by{" "}
              {transaction.seller.businessName || transaction.seller.fullName}
            </p>
            <SellerTrustBadge
              isVerifiedVendor={transaction.seller.isVerifiedVendor}
              completedCount={completedCount}
              disputeCount={disputeCount}
              kycTier={transaction.seller.kycTier}
            />
          </div>
          <StatusBadge status={transaction.status} />
        </div>

        <p className="mt-3 text-sm text-slate-600">
          {transaction.description}
        </p>

        <dl className="mt-4 space-y-1 border-t border-slate-100 pt-4 text-sm">
          <div className="flex justify-between">
            <dt className="text-slate-500">Item price</dt>
            <dd className="text-slate-900">
              {formatNaira(transaction.itemAmount)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-500">Delivery fee</dt>
            <dd className="text-slate-900">
              {formatNaira(transaction.deliveryFee)}
            </dd>
          </div>
          {isDeposit && (
            <div className="flex justify-between text-amber-700">
              <dt>Commitment deposit ({transaction.depositPercent}%)</dt>
              <dd>{formatNaira(escrowedItemAmount)}</dd>
            </div>
          )}
          <div className="flex justify-between font-semibold text-slate-900">
            <dt>{isDeposit ? "You pay now" : "You pay"}</dt>
            <dd>{formatNaira(transaction.totalPaid)}</dd>
          </div>
          {isDeposit && balanceOnDelivery !== null && (
            <div className="flex justify-between font-semibold text-amber-700">
              <dt>Balance payable to seller on delivery</dt>
              <dd>{formatNaira(balanceOnDelivery)}</dd>
            </div>
          )}
          {!isDeposit && !transaction.totalPaid.equals(totalDue) && (
            <p className="text-xs text-slate-400">
              Includes a share of the escrow protection fee.
            </p>
          )}
        </dl>

        <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
          Your money is held securely until you confirm the item arrived as
          described, or {config.autoReleaseHours} hours after delivery —
          whichever comes first.
        </p>
      </div>

      <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
        {transaction.status === "PENDING_PAYMENT" ? (
          <CheckoutForm
            reference={transaction.reference}
            banks={banks}
            showDevSimulate={process.env.NODE_ENV === "development"}
          />
        ) : (
          <Tracker
            reference={transaction.reference}
            status={transaction.status}
            deliveryOtp={transaction.deliveryOtp}
            autoReleaseAt={transaction.autoReleaseAt?.toISOString() ?? null}
            platformName={config.platformName}
            title={transaction.title}
            sellerName={
              transaction.seller.businessName || transaction.seller.fullName
            }
            sellerPhone={transaction.seller.phone}
            supportWhatsApp={config.supportWhatsApp}
            supportEmail={config.supportEmail}
            totalPaid={transaction.totalPaid.toString()}
            completedAt={transaction.completedAt?.toISOString() ?? null}
            buyerName={transaction.buyerName ?? "Buyer"}
            escrowFee={transaction.escrowFee.toString()}
            payout={payout.toString()}
            receiptUrl={`${appOrigin}/pay/${transaction.reference}`}
            buyerAuthorizedAt={transaction.buyerAuthorizedAt?.toISOString() ?? null}
            paymentMode={transaction.paymentMode}
            upfrontAmountKobo={transaction.upfrontAmountKobo}
            balanceOnDeliveryKobo={transaction.balanceOnDeliveryKobo}
            dispute={
              transaction.dispute
                ? {
                    reasonLabel:
                      DISPUTE_REASON_LABEL[transaction.dispute.reason as DisputeReason] ??
                      transaction.dispute.reason,
                    description: transaction.dispute.description,
                    evidenceUrls: transaction.dispute.evidenceUrls,
                    messages: transaction.dispute.messages.map((m) => ({
                      id: m.id,
                      senderRole: m.senderRole,
                      senderName: m.senderName,
                      message: m.message,
                      evidenceUrl: m.evidenceUrl,
                      createdAt: m.createdAt.toISOString(),
                    })),
                  }
                : null
            }
          />
        )}
      </div>

      <SellerConversionCard
        allowNewSignups={config.allowNewSignups}
        ownerId={transaction.sellerId}
      />
      </div>
    </div>
  );
}
