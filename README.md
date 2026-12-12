# TrustPay NG

Escrow and order fulfillment for Nigerian social commerce (WhatsApp, Instagram, TikTok). See [CLAUDE.md](./CLAUDE.md) for the full product/engineering spec.

## Database

Supabase project **trustpay-ng** (ref `aglfrzwutiterwxgquct`, region eu-west-2). The schema is already applied there. For local dev:

```bash
cp .env.example .env
```

Then get `DATABASE_URL` (pooled, port 6543) and `DIRECT_URL` (direct, port 5432) from the Supabase dashboard → this project → Project Settings → Database → Connect, and fill in the password. `DIRECT_URL` is only used by `prisma migrate`/`db push`; the app uses the pooled `DATABASE_URL` at runtime.

Current `.env` credentials are live and verified (both pooled and direct connections). Schema is up to date — `npx prisma migrate status` reports no pending migrations.

## File storage

Dispatch proof and dispute evidence upload to the Supabase Storage bucket `escrow-proofs` on the same project (public, 15MB file limit, images + mp4/mov only). Set `SUPABASE_URL` and `SUPABASE_ANON_KEY` in `.env` (get the anon/publishable key from the Supabase dashboard → this project → Project Settings → API).

## Getting started

```bash
npm install
npm run db:push   # only needed after changing prisma/schema.prisma — already applied once
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Status

- **Phase 1 — Setup & DB**: done. Next.js 15 + TypeScript + Tailwind v4 scaffolded; `prisma/schema.prisma` written and applied to the `trustpay-ng` Supabase project (Users, EscrowTransactions, Disputes, LedgerEntries, WebhookEvents).
- **Phase 2 — Payment Engine**: done. `src/lib/paystack.ts` (init/verify transaction, transfer recipients/payouts, HMAC SHA512 webhook signature check) and `/api/webhooks/paystack` (signature-verified, idempotent `charge.success` handling that funds the escrow and issues the buyer's delivery OTP).
- **Phase 3 — Escrow APIs**: done. `src/lib/flows.ts` (Flow B–D state transitions) plus server actions in `src/app/actions/escrow.ts`: create link, fund (Paystack or dev-simulate), mark dispatched (file upload to Supabase Storage), verify delivery OTP, release funds, seller bank setup + withdrawal. Added `feePayer` to the schema (not in the original Prisma snippet) so Flow A's "who pays the escrow fee" choice has somewhere to live, and made `buyerName`/`buyerPhone`/`deliveryAddress`/`deliveryOtp` nullable since they're only known once Flow B happens, after the link already exists. **Release is instant**: `confirmAndReleaseAction` credits the seller's `walletBalance` inside a single `prisma.$transaction()` the moment the buyer confirms — there's no delay, polling, or queued job on that path.
- **Phase 4 — Frontend**: done. `/login` (seller sign-in — see auth note below), `/dashboard/seller` (create-link form with live fee calculator, order list, dispatch upload, bank details + withdraw), `/pay/[reference]` (buyer checkout below `PENDING_PAYMENT`, order tracker with OTP display / confirm-and-release / countdown above it, plus a dev-only "Simulate Payment" button), `/verify-delivery/[reference]` (rider/seller OTP entry).
- **Phase 5 — Automation & Admin**: done. `/api/cron/auto-release` is strictly a **fallback** for when the buyer neither confirms nor disputes — bearer-token-protected, idempotent per transaction, releases every `DELIVERED_PENDING` order past its `autoReleaseAt` (which a dispute naturally excludes, since that moves status to `DISPUTED`); scheduled daily via `vercel.json`. `/dashboard/admin` lists open disputes and lets an admin compare the seller's dispatch proof against the buyer's evidence, then resolve one of three ways: **Release to Seller** (dispute unfounded — full payout, same math as a normal confirmation), **PoD Protection** (item matched but the buyer wasn't available/changed their mind — seller keeps only the delivery fee, buyer is refunded the item price), or **Refund Buyer** (item wrong/damaged — full refund, seller gets nothing). Buyers can open a dispute from `/pay/[reference]` during the 24h inspection window via a "Report a Problem" modal (reason, description, photo/video evidence upload), which freezes the order out of the auto-release fallback. Added `src/lib/flows.ts`'s `raiseDispute`/`resolveDisputeForSeller`/`resolveDisputeReleaseToSeller`/`resolveDisputeForBuyer`, `refundTransaction` in `paystack.ts`, and a minimal admin session (`/admin/setup` gated by a server-only `ADMIN_SETUP_KEY`, `/admin/login`) alongside the existing seller auth.
- **Production hardening**: done.
  - **Passwords**: `users.passwordHash` is a required column (scrypt, random salt, `src/lib/password.ts`, Node's built-in `crypto` — no new auth dependency). Seller sign-in (`/login`) and admin login (`/admin/login`, `/admin/setup`) now verify a password against the stored hash instead of trusting the email alone; a new account hashes and stores the password it's given. Buyers still never need an account.
  - **File storage**: dispatch proof and dispute evidence upload to the public Supabase Storage bucket `escrow-proofs` (`src/lib/supabase.ts`, `src/lib/upload.ts`) instead of local disk, so uploads persist across deploys/requests on Vercel's ephemeral filesystem. The bucket has a public-read policy plus a scoped insert policy for the `anon` role — writes are still gated by the app's own session checks before `upload.ts` is ever called.
  - **Cron schedule**: `vercel.json` runs `/api/cron/auto-release` once daily (`0 0 * * *`, midnight UTC) instead of every 15 minutes, since the target deploy is Vercel's **Hobby** plan, which only permits daily cron jobs (an hourly or finer expression fails the deploy). This means a buyer who neither confirms nor disputes can wait up to ~24h past their `autoReleaseAt` for the fallback to fire — the instant-release path (buyer taps confirm) is completely unaffected by this and still has zero delay. Move to a more frequent schedule once on a paid plan, or trigger the endpoint from an external scheduler (cron-job.org, GitHub Actions, etc.) if that's preferred over upgrading.
- **Live Paystack hardening**: done, based on issues found testing against real Paystack test-mode traffic.
  - **Payment redirect verification fallback**: `src/lib/verify-redirect.ts`, wired into `/pay/[reference]`. Paystack's checkout redirects the buyer straight back to that page (often before the webhook arrives); if the order is still `PENDING_PAYMENT` and the URL carries `?trxref=`/`?reference=`, the page independently re-verifies the payment server-side via `GET /transaction/verify/:reference` (never trusts the bare redirect) and, only on a confirmed `status: "success"` with the full amount paid, funds the order and issues the delivery OTP. The DB update is a conditional `updateMany` keyed on `status: "PENDING_PAYMENT"`, so if the webhook wins the race instead, this path loses the claim and sends no duplicate notification.
  - **Starter Business payout queue**: `withdrawToBankAction` (`src/app/actions/escrow.ts`) still debits the seller's wallet and logs the ledger entry immediately, but when Paystack's Transfer API rejects the payout because the account is on a Starter Business plan (text match on Paystack's rejection wording), it creates a `PayoutRequest` row (`status: PENDING_MANUAL`) instead of failing the withdrawal outright, and the seller sees "Withdrawal request submitted — payouts process within 2 hours." `/dashboard/admin` lists every `PENDING_MANUAL` request with a "Mark Paid" button (`markPayoutPaidAction`) for once the seller's been paid out-of-band.

### Auth note

Sellers and admins authenticate with email + password (scrypt-hashed, see above) via a lightweight custom session (`src/lib/session.ts` + `src/middleware.ts`, signed cookie) rather than Auth.js/Clerk — adequate for now but worth replacing with a maintained library before real scale. Admins are provisioned once via `/admin/setup`, which requires both the server's `ADMIN_SETUP_KEY` env value and a password — there's no open self-registration for that role. Buyers never need an account — Flow B is purely reference-based, matching the "zero friction" design goal.

### Dev Simulate Payment

On `/pay/[reference]`, while `PENDING_PAYMENT` and `NODE_ENV=development`, a second button next to "Pay Securely into Escrow" applies the same effect the Paystack webhook would on `charge.success` — no live Paystack keys needed to exercise the full escrow flow locally. The guard is server-side (the action checks `NODE_ENV` itself), not just a hidden button.

### Auto-release cron

`GET`/`POST /api/cron/auto-release` requires `Authorization: Bearer $CRON_SECRET` (Vercel Cron sends this automatically once `vercel.json` is deployed; `GET` also accepts `?secret=` for manual/local triggering). It never calls Paystack — funds move only inside the app's own ledger/wallet, same as a buyer-confirmed release.

### Caveats

- Paystack refunds (`refundTransaction`, used when an admin resolves a dispute) are best-effort and only logged on failure — they will legitimately fail in dev/test since `devSimulatePaymentAction` never creates a real Paystack charge to refund. The database/wallet state is the authoritative record regardless.
- The auto-release fallback runs once daily (Vercel Hobby plan limit), so it can lag up to ~24h past an order's `autoReleaseAt` before it fires. This only affects buyers who never confirm and never dispute — anyone who taps "Confirm & Release" still gets paid instantly, and this is purely a safety net for silence.
- `SUPABASE_ANON_KEY` is safe to keep server-only (not `NEXT_PUBLIC_`) here: the `escrow-proofs` bucket's insert policy is scoped to that one bucket, and uploads only ever happen from already-session-gated server actions, never from the browser.
- The Starter Business rejection is detected by matching Paystack's error text (`starter business|starter plan|third[- ]?part(?:y|ies)`, case-insensitive) rather than a documented error code, since Paystack doesn't expose a stable code for this case — if Paystack changes the wording, the regex in `src/app/actions/escrow.ts` needs updating too.
