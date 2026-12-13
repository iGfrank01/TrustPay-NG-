-- Repurpose the existing (previously unused) KYCStatus enum for the new Tier 2/3 review workflow
ALTER TYPE "KYCStatus" RENAME VALUE 'UNVERIFIED' TO 'NONE';
ALTER TYPE "KYCStatus" RENAME VALUE 'VERIFIED' TO 'APPROVED';
ALTER TABLE "users" ALTER COLUMN "kycStatus" SET DEFAULT 'NONE';

ALTER TABLE "users" ADD COLUMN "kycTier" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "users" ADD COLUMN "kycIdType" TEXT;
ALTER TABLE "users" ADD COLUMN "kycIdNumber" TEXT;
ALTER TABLE "users" ADD COLUMN "kycDocumentUrl" TEXT;
ALTER TABLE "users" ADD COLUMN "kycRejectionReason" TEXT;
ALTER TABLE "users" ADD COLUMN "kycSubmittedAt" TIMESTAMP(3);

ALTER TABLE "platform_config" ADD COLUMN "tier1MaxOrderNaira" INTEGER NOT NULL DEFAULT 250000;
ALTER TABLE "platform_config" ADD COLUMN "tier2MaxOrderNaira" INTEGER NOT NULL DEFAULT 5000000;
ALTER TABLE "platform_config" ADD COLUMN "allowDepositMode" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "platform_config" ADD COLUMN "defaultDepositPercent" INTEGER NOT NULL DEFAULT 20;

ALTER TABLE "escrow_transactions" ADD COLUMN "paymentMode" TEXT NOT NULL DEFAULT 'FULL';
ALTER TABLE "escrow_transactions" ADD COLUMN "depositPercent" INTEGER NOT NULL DEFAULT 100;
ALTER TABLE "escrow_transactions" ADD COLUMN "upfrontAmountKobo" INTEGER;
ALTER TABLE "escrow_transactions" ADD COLUMN "balanceOnDeliveryKobo" INTEGER;
