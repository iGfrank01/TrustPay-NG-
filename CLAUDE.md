# CLAUDE.md — TrustPay NG (Nigerian Social Commerce Escrow Platform)

## 1. Project Overview & Core Philosophy
TrustPay NG is a premium, high-trust digital escrow and order fulfillment web app for the Nigerian social commerce market (Instagram, WhatsApp, TikTok vendors and buyers).

The Problem:
- Sellers lose money on Pay on Delivery (PoD) when buyers are unavailable, out of town, or refuse items on arrival.
- Buyers fear paying upfront due to scams, damaged goods, or wrong items.

The Solution:
An intermediary platform that holds buyer funds in a secure escrow wallet until delivery is verified via a 4-digit Delivery OTP and an inspection timer expires.

Design & UX:
- Premium fintech look: clean, minimalist, high-trust UI (think Paystack, Moniepoint, Stripe). Deep emerald greens, slate grays, crisp whites, clear status badges.
- Mobile-first, zero friction: 90%+ of users come from WhatsApp/Instagram links on mobile browsers. Buyers pay via a shared Escrow Payment Link with no app download.

## 2. Tech Stack
- Framework: Next.js 15 (App Router, Server Actions, TypeScript)
- UI: Tailwind CSS + Shadcn UI + Lucide Icons
- Database: PostgreSQL (Supabase or Neon) + Prisma ORM
- Auth: Auth.js v5 or Clerk (Email/Password + Phone OTP)
- Payments: Paystack API (NGN, Dedicated Virtual Accounts, Transfer API for payouts, Webhooks)
- Background jobs: Inngest or Trigger.dev (for the 24-hour auto-release timer)
- File storage: Supabase Storage (public bucket, dispatch proof and dispute evidence)
- Notifications: Termii (SMS/WhatsApp OTPs and alerts) + Resend (email)

## 3. Database Schema (Prisma)
Cover Users, Wallets, Escrow Transactions, Disputes and Ledger Logs.

```prisma
enum Role { BUYER SELLER ADMIN }
enum KYCStatus { UNVERIFIED PENDING VERIFIED REJECTED }
enum EscrowStatus {
  PENDING_PAYMENT     // Link created, awaiting buyer deposit
  FUNDED              // Paystack payment confirmed, seller told to ship
  DISPATCHED          // Seller uploaded dispatch proof, marked shipped
  DELIVERED_PENDING   // Rider entered OTP; 24hr inspection timer started
  COMPLETED           // Buyer confirmed OR timer expired; funds to seller wallet
  DISPUTED            // Buyer raised issue in window; funds frozen
  REFUNDED            // Dispute resolved for buyer
  CANCELLED           // Cancelled before dispatch
}

model User {
  id                    String    @id @default(cuid())
  email                 String    @unique
  phone                 String    @unique
  fullName              String
  businessName          String?
  role                  Role      @default(BUYER)
  kycStatus             KYCStatus @default(UNVERIFIED)
  bvnOrNinHash          String?
  bankCode              String?
  accountNumber         String?
  accountName           String?
  paystackRecipientCode String?
  walletBalance         Decimal   @default(0.00) @db.Decimal(12, 2)
  createdAt             DateTime  @default(now())
  updatedAt             DateTime  @updatedAt
  sales                 EscrowTransaction[] @relation("SellerTransactions")
  purchases             EscrowTransaction[] @relation("BuyerTransactions")
}

model EscrowTransaction {
  id               String       @id @default(cuid())
  reference        String       @unique // e.g. TRX-89234-NG
  title            String
  description      String
  itemAmount       Decimal      @db.Decimal(12, 2)
  deliveryFee      Decimal      @db.Decimal(12, 2)
  escrowFee        Decimal      @db.Decimal(12, 2) // platform revenue, 1.5% to 2.5%
  totalPaid        Decimal      @db.Decimal(12, 2)
  status           EscrowStatus @default(PENDING_PAYMENT)
  deliveryOtp      String       // 4-digit, buyer only
  dispatchProofUrl String?
  deliveryAddress  String
  buyerPhone       String
  sellerId         String
  seller           User         @relation("SellerTransactions", fields: [sellerId], references: [id])
  buyerId          String?
  buyer            User?        @relation("BuyerTransactions", fields: [buyerId], references: [id])
  fundedAt         DateTime?
  dispatchedAt     DateTime?
  deliveredAt      DateTime?
  autoReleaseAt    DateTime?    // deliveredAt + 24h
  completedAt      DateTime?
  dispute          Dispute?
  createdAt        DateTime     @default(now())
  updatedAt        DateTime     @updatedAt
}

model Dispute {
  id            String            @id @default(cuid())
  transactionId String            @unique
  transaction   EscrowTransaction @relation(fields: [transactionId], references: [id])
  reason        String
  description   String
  evidenceUrls  String[]
  status        String            @default("OPEN") // OPEN, RESOLVED_BUYER, RESOLVED_SELLER
  adminNotes    String?
  createdAt     DateTime          @default(now())
}
```

## 4. Core Flows

**Flow A, Create Escrow Link (Seller):** seller enters item name, condition/specs, price, delivery fee, and who pays the escrow fee (seller, buyer or split 50/50). System creates a shareable link `trustpay.ng/pay/[reference]` to paste in WhatsApp or Instagram.

**Flow B, Fund Escrow (Buyer):** buyer opens `/pay/[reference]`, sees seller's verified badge, item details, price breakdown and protection rules, enters name, phone and address, taps "Pay Securely into Escrow". Paystack checkout (transfer, USSD, card). On `charge.success` webhook: status `FUNDED`, generate a random 4-digit `deliveryOtp` and send it to the buyer only by SMS/WhatsApp, alert seller "Order Funded! Ship item now."

**Flow C, Dispatch & Delivery:** seller uploads a package photo/video and marks Dispatched (`DISPATCHED`). At handover the buyer gives the rider the OTP; rider or seller enters it at `/verify-delivery/[reference]`. Then status `DELIVERED_PENDING`, `deliveredAt = now`, `autoReleaseAt = now + 24h`, and a background job is scheduled for `autoReleaseAt`.

**Flow D, Release & Payout:** instant release is the primary path — the moment the buyer taps "Confirm Item & Release Funds," status goes to `COMPLETED` and `itemAmount + deliveryFee` minus the seller's share of the escrow fee is credited to the seller's `walletBalance` immediately, in one `prisma.$transaction()`, with zero delay. The 24-hour timer (`autoReleaseAt`) is strictly a fallback: if the buyer neither confirms nor opens a dispute, the same release logic runs automatically once it expires. Seller can "Withdraw to Bank" via Paystack Transfer API.

**Flow E, Disputes:** a dispute within the 24h window sets `DISPUTED` and freezes funds (removing the order from the auto-release fallback, since that only ever touches `DELIVERED_PENDING` orders); admin compares dispatch proof with buyer evidence and resolves one of three ways: (1) **Release to Seller** — dispute unfounded, full payout identical to a normal buyer confirmation; (2) **PoD Logistics Protection** — item matches but the buyer changed their mind or wasn't available, so only the `deliveryFee` is paid to the seller from escrow and the rest (`itemAmount`) is refunded to the buyer; (3) **Refund Buyer** — item was wrong or damaged, full refund, seller gets nothing.

## 5. Security & Financial Rules (must enforce)
1. Verify `x-paystack-signature` with HMAC SHA512 before handling any payment event.
2. Webhooks and payouts must be idempotent: retries never double-credit or double-pay.
3. Wrap every wallet update and escrow state change in `prisma.$transaction()`.
4. Protect `/dashboard/seller`, `/dashboard/buyer` and `/admin` with role-based middleware. Never send `deliveryOtp` to the seller's client.
5. Store money as `Decimal(12, 2)`; convert to kobo (x100) only at the Paystack boundary. Show currency as ₦150,000.00.
6. Seller and admin accounts require a password: store only a salted hash (`passwordHash`, scrypt or bcrypt — never plaintext), verify it on every login, and never accept an email address alone as proof of identity.

## 6. Build Order
1. Phase 1 (Setup & DB): Next.js 15 + TypeScript, Tailwind, Shadcn UI, Prisma. Write `schema.prisma` and push to the database.
2. Phase 2 (Payment Engine): `src/lib/paystack.ts` and `/api/webhooks/paystack` with signature check and idempotency.
3. Phase 3 (Escrow APIs): create link, mark dispatched (with upload), verify delivery OTP, release funds.
4. Phase 4 (Frontend): mobile-first `/pay/[reference]` checkout, seller dashboard with fee calculator and bank payouts, order tracking timeline.
5. Phase 5 (Automation & Admin): 24-hour auto-release job and admin dispute panel.
