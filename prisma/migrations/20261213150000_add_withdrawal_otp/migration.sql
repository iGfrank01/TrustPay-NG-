ALTER TABLE "users" ADD COLUMN "withdrawalOtpHash" TEXT;
ALTER TABLE "users" ADD COLUMN "withdrawalOtpExpiresAt" TIMESTAMP(3);
ALTER TABLE "platform_config" ADD COLUMN "withdrawalOtpExpiryMinutes" INTEGER NOT NULL DEFAULT 10;
