-- Rename maxOrderAmountKobo -> maxOrderAmountNaira (now stores Naira directly, not kobo, to
-- stay within Postgres Int range at high ticket sizes such as vehicles), and reset it to the
-- new Naira-denominated default (₦500,000,000).
ALTER TABLE "platform_config" RENAME COLUMN "maxOrderAmountKobo" TO "maxOrderAmountNaira";
UPDATE "platform_config" SET "maxOrderAmountNaira" = 500000000 WHERE "id" = 'default';

-- Buyer self-authorization for instant seller claim, bypassing the 24h inspection window.
ALTER TABLE "escrow_transactions" ADD COLUMN "buyerAuthorizedAt" TIMESTAMP(3);
ALTER TABLE "escrow_transactions" ADD COLUMN "buyerAuthorizedIp" TEXT;
