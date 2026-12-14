-- Users: wrong-attempt counters for signup/withdrawal OTP voiding
ALTER TABLE "users" ADD COLUMN "signupOtpAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "users" ADD COLUMN "withdrawalOtpAttempts" INTEGER NOT NULL DEFAULT 0;

-- EscrowTransaction: hash+encrypted delivery OTP, buyer identity token
ALTER TABLE "escrow_transactions" ADD COLUMN "deliveryOtpHash" TEXT;
ALTER TABLE "escrow_transactions" ADD COLUMN "deliveryOtpEncrypted" TEXT;
ALTER TABLE "escrow_transactions" ADD COLUMN "deliveryOtpAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "escrow_transactions" ADD COLUMN "buyerTokenHash" TEXT;
ALTER TABLE "escrow_transactions" ADD COLUMN "buyerTokenEncrypted" TEXT;
ALTER TABLE "escrow_transactions" DROP COLUMN "deliveryOtp";

-- Postgres-backed rate limiter
CREATE TABLE "rate_limit_hits" (
    "id" TEXT NOT NULL,
    "bucket" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rate_limit_hits_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "rate_limit_hits_bucket_createdAt_idx" ON "rate_limit_hits"("bucket", "createdAt");
