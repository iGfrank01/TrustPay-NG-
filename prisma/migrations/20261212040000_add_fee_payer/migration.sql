-- CreateEnum
CREATE TYPE "FeePayer" AS ENUM ('SELLER', 'BUYER', 'SPLIT');

-- AlterTable
ALTER TABLE "escrow_transactions" ADD COLUMN "feePayer" "FeePayer" NOT NULL DEFAULT 'BUYER';
