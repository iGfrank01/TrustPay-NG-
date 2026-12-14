-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('SUPER_ADMIN', 'FINANCE_ADMIN', 'SUPPORT_ADMIN', 'COMPLIANCE_ADMIN');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'EXECUTED');

-- CreateEnum
CREATE TYPE "ApprovalActionType" AS ENUM ('FORCE_RELEASE', 'FORCE_REFUND', 'WALLET_ADJUSTMENT', 'MANUAL_PAYOUT_APPROVAL');

-- AlterTable
ALTER TABLE "platform_config" ADD COLUMN     "dualApprovalExpiryHours" INTEGER NOT NULL DEFAULT 24,
ADD COLUMN     "dualApprovalThresholdKobo" INTEGER NOT NULL DEFAULT 50000000;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "adminRole" "AdminRole",
ADD COLUMN     "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "mfaEnrolledAt" TIMESTAMP(3),
ADD COLUMN     "mfaLastUsedCounter" INTEGER,
ADD COLUMN     "mfaSecretEncrypted" TEXT;

-- CreateTable
CREATE TABLE "admin_recovery_codes" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_recovery_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financial_approvals" (
    "id" TEXT NOT NULL,
    "actionType" "ApprovalActionType" NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "amount" DECIMAL(12,2),
    "reason" TEXT NOT NULL,
    "initiatorId" TEXT NOT NULL,
    "approverId" TEXT,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "approvedAt" TIMESTAMP(3),
    "executedAt" TIMESTAMP(3),
    "rejectedAt" TIMESTAMP(3),
    "rejectionNote" TEXT,

    CONSTRAINT "financial_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "admin_recovery_codes_userId_idx" ON "admin_recovery_codes"("userId");

-- CreateIndex
CREATE INDEX "financial_approvals_status_idx" ON "financial_approvals"("status");

-- CreateIndex
CREATE INDEX "financial_approvals_initiatorId_idx" ON "financial_approvals"("initiatorId");

-- CreateIndex
CREATE INDEX "financial_approvals_targetType_targetId_idx" ON "financial_approvals"("targetType", "targetId");

-- AddForeignKey
ALTER TABLE "admin_recovery_codes" ADD CONSTRAINT "admin_recovery_codes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

