-- AlterTable
ALTER TABLE "escrow_transactions" ALTER COLUMN "deliveryOtp" DROP NOT NULL;
ALTER TABLE "escrow_transactions" ALTER COLUMN "deliveryAddress" DROP NOT NULL;
ALTER TABLE "escrow_transactions" ALTER COLUMN "buyerPhone" DROP NOT NULL;
ALTER TABLE "escrow_transactions" ADD COLUMN "buyerName" TEXT;
