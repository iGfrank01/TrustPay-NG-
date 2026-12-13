ALTER TABLE "escrow_transactions" ADD COLUMN "paystackReference" TEXT;
CREATE UNIQUE INDEX "escrow_transactions_paystackReference_key" ON "escrow_transactions"("paystackReference");
