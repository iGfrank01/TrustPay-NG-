-- Mandatory sign-up OTP verification
ALTER TABLE "users" ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN "signupOtpHash" TEXT;
ALTER TABLE "users" ADD COLUMN "signupOtpExpiresAt" TIMESTAMP(3);
-- Grandfather every existing account (admins included) so this feature never
-- locks out a user who signed up before it shipped.
UPDATE "users" SET "emailVerifiedAt" = "createdAt" WHERE "emailVerifiedAt" IS NULL;

ALTER TABLE "platform_config" ADD COLUMN "requireSignupOtp" BOOLEAN NOT NULL DEFAULT true;

-- Public vendor storefront + Meta auto-reply connection
ALTER TABLE "users" ADD COLUMN "vendorSlug" TEXT;
ALTER TABLE "users" ADD COLUMN "metaPageId" TEXT;
ALTER TABLE "users" ADD COLUMN "metaPageAccessToken" TEXT;
CREATE UNIQUE INDEX "users_vendorSlug_key" ON "users"("vendorSlug");
CREATE UNIQUE INDEX "users_metaPageId_key" ON "users"("metaPageId");

-- Normalize every existing Nigerian phone number to "+234XXXXXXXXXX" so
-- every write path (signup, checkout, lookups) compares the same shape.
UPDATE "users" SET "phone" = '+234' || substring("phone" from 2)
  WHERE "phone" LIKE '0%' AND length("phone") = 11;
UPDATE "escrow_transactions" SET "buyerPhone" = '+234' || substring("buyerPhone" from 2)
  WHERE "buyerPhone" LIKE '0%' AND length("buyerPhone") = 11;

-- Reusable /buy/[slug] product links
CREATE TABLE "product_links" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "itemAmount" DECIMAL(12,2) NOT NULL,
    "deliveryFee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "feePayer" "FeePayer" NOT NULL DEFAULT 'BUYER',
    "paymentMode" TEXT NOT NULL DEFAULT 'FULL',
    "depositPercent" INTEGER NOT NULL DEFAULT 100,
    "imageUrl" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "orderCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_links_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "product_links_slug_key" ON "product_links"("slug");
CREATE INDEX "product_links_sellerId_idx" ON "product_links"("sellerId");
ALTER TABLE "product_links" ADD CONSTRAINT "product_links_sellerId_fkey"
  FOREIGN KEY ("sellerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "escrow_transactions" ADD COLUMN "productLinkId" TEXT;
CREATE INDEX "escrow_transactions_productLinkId_idx" ON "escrow_transactions"("productLinkId");
ALTER TABLE "escrow_transactions" ADD CONSTRAINT "escrow_transactions_productLinkId_fkey"
  FOREIGN KEY ("productLinkId") REFERENCES "product_links"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Instagram/Facebook comment auto-reply rules
CREATE TABLE "auto_reply_rules" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "productLinkId" TEXT NOT NULL,
    "replyText" TEXT NOT NULL,
    "dmText" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "auto_reply_rules_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "auto_reply_rules_sellerId_idx" ON "auto_reply_rules"("sellerId");
ALTER TABLE "auto_reply_rules" ADD CONSTRAINT "auto_reply_rules_sellerId_fkey"
  FOREIGN KEY ("sellerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "auto_reply_rules" ADD CONSTRAINT "auto_reply_rules_productLinkId_fkey"
  FOREIGN KEY ("productLinkId") REFERENCES "product_links"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
