-- AlterTable: users moderation & VIP fee override
ALTER TABLE "users"
  ADD COLUMN "isSuspended" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "suspendedReason" TEXT,
  ADD COLUMN "isVerifiedVendor" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "customFeePercent" DOUBLE PRECISION;

-- AlterTable: snapshot the fee % actually applied at order creation
ALTER TABLE "escrow_transactions"
  ADD COLUMN "feePercentApplied" DOUBLE PRECISION NOT NULL DEFAULT 2.0;

-- CreateTable: PlatformConfig
CREATE TABLE "platform_config" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "platformName" TEXT NOT NULL DEFAULT 'TrustPay NG',
    "supportEmail" TEXT NOT NULL DEFAULT 'support@trustpay.ng',
    "supportWhatsApp" TEXT NOT NULL DEFAULT '',
    "currencyCode" TEXT NOT NULL DEFAULT 'NGN',
    "currencySymbol" TEXT NOT NULL DEFAULT '₦',
    "escrowFeePercent" DOUBLE PRECISION NOT NULL DEFAULT 2.0,
    "minEscrowFeeKobo" INTEGER NOT NULL DEFAULT 10000,
    "maxEscrowFeeKobo" INTEGER NOT NULL DEFAULT 5000000,
    "minOrderAmountKobo" INTEGER NOT NULL DEFAULT 100000,
    "maxOrderAmountKobo" INTEGER NOT NULL DEFAULT 500000000,
    "minWithdrawalKobo" INTEGER NOT NULL DEFAULT 100000,
    "autoReleaseHours" INTEGER NOT NULL DEFAULT 24,
    "payoutSlaHours" INTEGER NOT NULL DEFAULT 2,
    "allowNewSignups" BOOLEAN NOT NULL DEFAULT true,
    "payoutsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "requireBankVerification" BOOLEAN NOT NULL DEFAULT true,
    "announcementBanner" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable: AdminAuditLog
CREATE TABLE "admin_audit_logs" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT,
    "previousValue" JSONB,
    "newValue" JSONB,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "admin_audit_logs_adminId_idx" ON "admin_audit_logs"("adminId");

-- CreateIndex
CREATE INDEX "admin_audit_logs_targetType_targetId_idx" ON "admin_audit_logs"("targetType", "targetId");
