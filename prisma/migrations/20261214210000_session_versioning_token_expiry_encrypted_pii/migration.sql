ALTER TABLE "users" ADD COLUMN "passwordResetTokenHash" TEXT;
CREATE UNIQUE INDEX "users_passwordResetTokenHash_key" ON "users"("passwordResetTokenHash");
ALTER TABLE "users" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "users" ADD COLUMN "kycIdNumberEncrypted" TEXT;
ALTER TABLE "users" ADD COLUMN "metaPageAccessTokenEncrypted" TEXT;
ALTER TABLE "escrow_transactions" ADD COLUMN "buyerTokenExpiresAt" TIMESTAMP(3);
