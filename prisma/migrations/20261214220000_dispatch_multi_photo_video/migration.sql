-- AlterTable
ALTER TABLE "escrow_transactions" ADD COLUMN     "dispatchProofUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "dispatchVideoUrl" TEXT;
