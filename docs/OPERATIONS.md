# TrustPay NG — Operations Runbook

This covers database backup/restore, deployment/rollback, and the
reconciliation cron's operational limits. It documents what exists today —
it does not claim anything here has been exercised against production.

## Database backup & restore (Supabase)

The database is a Supabase Postgres project (ref `aglfrzwutiterwxgquct`).

**Backups — what Supabase provides automatically:**
- Daily automated backups are included on Supabase's paid plans (Pro and
  above) with a retention window set by plan tier. **The free/trial tier
  does not include automated backups.** Confirm the project's current plan
  in the Supabase dashboard (Project Settings → Billing) before relying on
  this — if the project is still on the free tier, there is currently no
  automated backup at all, and that is a real operational gap, not a
  theoretical one. Upgrading to Pro ($25/mo at time of writing, confirm
  current pricing) is the straightforward fix; it is a paid dependency and
  is called out here rather than enabled automatically.
- Point-in-time recovery (PITR) is a higher Supabase tier still. Without it,
  restore granularity is limited to whatever the daily backup captured.

**Manual backup (works on any tier, costs nothing but time/storage):**
```bash
# Full logical dump via the DIRECT_URL (not the pooled DATABASE_URL —
# pg_dump needs a direct, non-pgbouncer connection).
pg_dump "$DIRECT_URL" -F c -f trustpay-backup-$(date +%Y%m%d).dump
```
Store the dump somewhere outside Supabase itself (it is of no use as a
backup if it lives next to the thing it backs up). Run this before any
manual production migration (see below) and on whatever schedule the
project's actual Supabase plan doesn't already cover.

**Restore:**
```bash
# Into a NEW database first — never restore directly over a live one
# without a second pair of eyes and a confirmed reason.
pg_restore -d "$DIRECT_URL" --clean --if-exists trustpay-backup-YYYYMMDD.dump
```
`--clean --if-exists` drops and recreates objects that already exist, so
this is destructive to whatever is currently in the target database. Point
it at a scratch database to verify a dump is restorable before ever
pointing it at anything real.

**Rollback limitation worth naming explicitly:** nothing here undoes a
money movement. A database restore rolls back *rows*, not Paystack API
calls already made (a transfer already sent, a refund already processed).
Restoring to an earlier backup after a financial operation has gone out to
Paystack can leave the database and Paystack's own records disagreeing —
exactly the scenario the reconciliation cron
(`/api/cron/reconcile-refunds`) exists to catch, so run it manually right
after any database restore, before trusting the restored state.

## Deployment & rollback (Vercel)

Pushing to `main` auto-deploys via Vercel's GitHub integration
(`trust-pay-ng` project, already connected to `iGfrank01/TrustPay-NG-`).

**Before merging to `main`:** the CI workflow (`.github/workflows/ci.yml`)
runs type-checking, linting, the production build, and the automated
security/financial-integrity regression tests against a disposable Postgres
container — never the live database. A red CI run on a PR means do not
merge, full stop.

**Schema migrations in production — explicit, separate step:**
`vercel.json`'s deploy does **not** run `prisma migrate deploy` — Vercel
only builds and ships application code. A schema change must be applied to
the live Supabase database as its own, deliberate action (via the Supabase
MCP tooling, the Supabase SQL editor, or `prisma migrate deploy` run
manually with `DIRECT_URL` pointed at production), and only with explicit
user approval — this was an explicit constraint of this audit and should
remain one going forward. Never let a migration apply itself as a side
effect of a `git push`.

**Rollback:** Vercel keeps every previous deployment addressable; use
Vercel's dashboard ("Promote to Production" on an earlier deployment) or
`vercel rollback` to revert the application code instantly. This does **not**
revert a schema migration — if a bad deploy shipped alongside a schema
change, rolling back the app code while the new schema is still live can
break the *old* code against the *new* schema. Roll back app code and
schema together, deliberately, not by assuming one implies the other.

## Reconciliation cron frequency — a real, documented limit

`/api/cron/reconcile-refunds` now sweeps four categories of
possibly-stuck financial state every time it runs (see the file's own
comments): crashed dispute refunds, unconfirmed refunds, unconfirmed
payouts, and unfunded orders whose webhook never arrived.

`vercel.json` currently schedules it (and `/api/cron/auto-release`) once a
day (`0 0 * * *`). **Vercel's Hobby plan limits cron jobs to daily
invocation at most** — a stuck withdrawal or refund can sit unresolved for
up to 24 hours before this sweep ever looks at it. Running it every 10–15
minutes (matching the `STALE_AFTER_MS` window the code already uses)
requires a Vercel Pro plan (a paid upgrade — confirm current pricing before
committing to it). Until that upgrade happens, the cron's real-world
responsiveness is "once a day," and that should be treated as a known,
named limitation, not an oversight, when judging how quickly a stuck
withdrawal or refund actually gets caught.

## Admin MFA, role separation & dual-approval for high-risk actions

**Schema migration not yet applied.** The Prisma migration
`prisma/migrations/20261214200000_admin_mfer_roles_dual_approval/` exists
on disk and was validated (`prisma validate`, `prisma migrate diff`
against the live schema showed only additive, nullable/defaulted columns
and two new tables — nothing destructive) but was deliberately **not**
applied to the shared dev/production Supabase project in the session that
wrote it, per that session's explicit instructions. Apply it (`prisma
migrate deploy`, or the Supabase migration tool) and deploy the app code
in the same release — the code already handles a pre-migration admin row
safely (see "backward compatibility" below), but the reverse (new code,
old schema) will error on the new columns.

### TOTP MFA (`src/lib/mfa.ts`, `src/app/actions/mfa.ts`)

- Uses the `otpauth` npm package (RFC 6238) — never hand-rolled crypto —
  plus `qrcode` for the enrollment QR. The TOTP secret is encrypted at rest
  (`User.mfaSecretEncrypted`, AES-256-GCM via `secretCodec.ts`, same key as
  `deliveryOtpEncrypted`/buyer tokens) because verification needs it back
  in raw form; it is never stored in plaintext or as a one-way hash alone.
- **Enrollment** (`/dashboard/admin/security`): generates/stores the
  secret with `mfaEnabled` still `false`; a real 6-digit code must verify
  before `mfaEnabled` flips to `true` and one-time recovery codes are
  issued (shown exactly once, scrypt-hashed via `password.ts`'s hasher —
  not the sha256 OTP hasher, since these are long-lived, bypass-everything
  credentials, closer in risk profile to a password).
- **Login** (`adminLoginAction` in `src/app/actions/auth.ts`): an admin
  with `mfaEnabled = true` only gets a `purpose: "mfa_pending"` session
  (`createPendingMfaSession`, 10-minute cap) after a correct password —
  that session cannot reach any protected dashboard route
  (`middleware.ts` + `getCurrentAdmin`/`getCurrentSeller` both reject
  `purpose !== "full"`) until `/admin/mfa/verify` accepts a TOTP or
  recovery code and calls the normal `createSession`. **An admin with
  `mfaEnabled = false` — every admin that pre-dates this feature, and
  anyone who hasn't enrolled yet — logs in exactly as before.** This is
  intentional: it is the mechanism that guarantees the rollout can never
  lock out the only administrator, per the explicit "preserve existing
  admin access during migration" requirement.
- **Replay protection**: `User.mfaLastUsedCounter` records the TOTP
  30-second step counter of the last code accepted (at login OR at a
  dual-approval approval — one shared field) and `verifyTotpCode` rejects
  any code at or before that counter, so a captured/observed code can
  never be replayed even within its own validity window.
- **Rate limiting**: `checkMfaRateLimit` (8 attempts / 15 minutes per
  admin, Postgres-backed via the existing `rateLimit.ts`) guards every
  TOTP/recovery-code check — login verification, approval, disable,
  and recovery-code regeneration all share this one budget per admin.
- **Recovery/reset**: an enrolled admin can self-service regenerate
  recovery codes or disable MFA (both require a fresh TOTP code; disabling
  also requires the account password). A **different** admin holding the
  `SUPER_ADMIN` role can force-reset another admin's MFA entirely (clears
  the secret and all recovery codes) from the same Security Settings page
  — the recovery path for "lost device AND lost recovery codes." A
  `SUPER_ADMIN` can never reset their own MFA this way (self-service
  disable only), so this can't become a self-bypass.
- Every enroll/verify/recovery-code-use/disable/reset event is written to
  `AdminAuditLog` (actions `MFA_ENROLLED`, `MFA_VERIFIED_LOGIN`,
  `MFA_RECOVERY_CODE_USED`, `MFA_DISABLED`, `MFA_RECOVERY_CODES_REGENERATED`,
  `MFA_RESET_BY_SUPER_ADMIN`).

### Admin role separation (`src/lib/adminRoles.ts`)

`User.adminRole` is one of `SUPER_ADMIN | FINANCE_ADMIN | SUPPORT_ADMIN |
COMPLIANCE_ADMIN`, nullable. **A `null` value is treated as
`SUPER_ADMIN`-equivalent** (`effectiveAdminRole()`) — every admin that
pre-dates this feature gets full access until someone explicitly assigns
a narrower role. This is a deliberate migration-safety default, not an
oversight: assign real roles to existing admins promptly after deploying,
via a direct database update (no UI exists yet for changing a role —
only Prisma Studio or a one-off script; see "setup still required" below).

Permissions are checked server-side in every sensitive action
(`assertAdminCan` in each `src/app/actions/admin.ts` function) — never
inferred from which buttons the UI renders. `SUPPORT_ADMIN` cannot
independently force-release, force-refund, adjust wallets, or approve
manual payouts, exactly as specified; it can suspend accounts and verify
vendors. `COMPLIANCE_ADMIN` can resolve disputes and approve KYC, not move
money directly. `FINANCE_ADMIN` can move money and approve dual-approval
requests, not edit platform config or reset another admin's password.
`SUPER_ADMIN` (including the null-fallback) can do everything.

### Dual approval (`src/lib/dualApproval.ts`)

`FORCE_RELEASE`, `FORCE_REFUND`, `WALLET_ADJUSTMENT`, and
`MANUAL_PAYOUT_APPROVAL` now check the order/adjustment/payout amount
against `PlatformConfig.dualApprovalThresholdKobo` (default ₦500,000) —
at or above it, the action is **not** executed immediately. Instead a
`FinancialApproval` row is queued (`PENDING`, expiring after
`dualApprovalExpiryHours`, default 24h) and surfaced in the "Pending
Financial Approvals" panel on `/dashboard/admin`. A **different** admin
(never the initiator — enforced by an atomic `updateMany` that can only
ever match one caller) must enter a **fresh** TOTP code to approve it;
that exact code is then recorded on `mfaLastUsedCounter` so it can't also
be replayed elsewhere. Approving runs the identical `perform*` helper the
immediate (below-threshold) path calls, so the two paths can never diverge
in behavior. If execution fails after a successful claim (e.g. the
Paystack call inside the refund path, which can't live inside a DB
transaction), the SAME approver can retry from the same panel — a
different admin can never take over an already-claimed request. A request
nobody acts on expires via the reconciliation cron (below) and can never
be approved after that point. The initiator can cancel their own
still-pending request; any other admin with the approval permission can
reject it with a note. Amounts below the threshold execute immediately,
exactly as before — existing low-value-operation behavior is unchanged.

### Testing

- `scripts/mfa-security-tests.js` — 40 assertions covering TOTP
  generate/verify/replay-rejection (against the real `otpauth` library),
  recovery-code hashing/normalization, the full role-permission matrix,
  and the dual-approval state machine (self-approval rejection, expiry,
  a genuine double-claim race, same-approver resume after a failed
  execution, reject vs. cancel) — entirely in-memory, **no database, no
  network, safe to run anywhere including CI with zero configuration.**
- `scripts/security-audit-tests.js` (the pre-existing write-test suite)
  now **fails closed** unless given a `TEST_DATABASE_URL` whose host is
  `localhost`/`127.0.0.1`/`postgres` — see that file's header comment.
  Dev and production share one Supabase project, so there is no other way
  to guarantee it never runs destructive/financial writes against real
  customer data. It was **not** run against the shared project in the
  session that added this guard.

### Setup still required before relying on this in production

1. Apply the migration (above).
2. Decide and assign real `adminRole` values for every existing admin —
   today they are all implicitly `SUPER_ADMIN` via the null-fallback.
3. Have every admin who can approve financial actions enroll in MFA from
   `/dashboard/admin/security` — an admin who hasn't enrolled can still
   log in, but `assertAdminCan`'s role check doesn't require MFA for
   non-approval actions, and `approveFinancialApprovalAction` will refuse
   anyone without `mfaEnabled = true`. Consider whether to also require
   it for `FORCE_RELEASE`/`FORCE_REFUND` below the dual-approval
   threshold — not currently enforced, to avoid locking out an
   unenrolled `SUPER_ADMIN` on day one.
4. Provision a genuinely separate database (blocked in this session by
   the platform's own tool-permission classifier when attempting to
   create one) if `scripts/security-audit-tests.js`'s write tests are to
   ever run again — point `TEST_DATABASE_URL` at it.

## Production environment-variable checklist

Names and purpose only — **never paste actual secret values into this
file, a commit, a PR description, or anywhere else checked into git.**
Verify each is set directly in the Vercel project's Environment Variables
UI. "Guarded" means the code already refuses to start (or clearly fails
the specific feature) rather than silently falling back to something
insecure if the variable is missing — confirmed by reading the code, not
assumed.

| Variable | Purpose | Guarded if missing? |
|---|---|---|
| `DATABASE_URL` | Prisma pooled connection (Supavisor, port 6543) | No fallback exists — the app cannot start without it. |
| `DIRECT_URL` | Prisma direct connection (port 5432), migrations only | Same — required for `prisma migrate deploy`. |
| `AUTH_SECRET` | Session-cookie HMAC signing key AND the AES-256-GCM key for `deliveryOtpEncrypted`/buyer tokens/MFA secrets (derived via sha256, so one variable, two uses) | **Yes** — `session-core.ts` and `secretCodec.ts` both throw at startup if unset and `NODE_ENV=production`. Confirm this is actually set in Vercel; do not rely on the throw being someone's first signal. |
| `CRON_SECRET` | Bearer-token auth for `/api/cron/*` routes | Yes — the route returns 500 rather than accepting any request if unset. |
| `ADMIN_SETUP_KEY` | Gates the one-time admin-account self-registration page | Yes — `adminSetupAction` refuses with a clear error if unset. |
| `PAYSTACK_SECRET_KEY` | Server-side Paystack API calls (initialize, verify, transfer, refund) | Yes — `getSecretKey()` in `paystack.ts` throws before every single Paystack request if unset (lazy, not at process start, but every call path is covered). |
| `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY` | Documented in prior `.env` setup | **Not referenced anywhere in `src` as of this review** — appears unused by the current checkout flow (server-redirect based, not inline Paystack Popup JS). Confirm intentional before treating as required. |
| `RESEND_API_KEY` / `RESEND_FROM_EMAIL` or `EMAIL_FROM` | Transactional email (OTPs, receipts) | `notify.ts`'s own documented pattern: missing keys log a clear warning and skip sending rather than crashing payment-critical flows — confirmed non-blocking by design, not a gap. |
| `TERMII_API_KEY` / `TERMII_SENDER_ID` | SMS/WhatsApp OTPs and alerts | Same non-blocking pattern as Resend. |
| `META_APP_SECRET` / `META_WEBHOOK_VERIFY_TOKEN` | Meta (Instagram/Facebook) comment-to-DM webhook signature verification | Yes — `verifySignature()` in `src/app/api/webhooks/meta/route.ts` explicitly rejects every event if `META_APP_SECRET` is unset, logging the reason rather than accepting anything unverified. Confirm both are actually set in production if the Meta auto-reply feature is in use. |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | File storage (dispatch/dispute evidence uploads) | `supabase.ts` explicitly checks both are present before use. |
| `SUPABASE_ANON_KEY` | Documented in prior `.env` setup | **Not referenced anywhere in `src`** — the app uses the service-role key + Prisma directly, not the Supabase JS client with an anon key. Likely unused; confirm before assuming it does anything. |
| `NEXT_PUBLIC_APP_URL` | Absolute URLs in links sent by SMS/email/WhatsApp, and the Paystack callback URL fallback | `paystack.ts` prefers the live request's own `host` header first and only falls back to this — confirm it is set anyway, since some code paths (background cron jobs with no request context) have no `host` header to fall back from. |
| `TEST_DATABASE_URL` | **Test-only.** Never set in the Vercel production or preview environment — it exists solely so `scripts/security-audit-tests.js` can run locally against an isolated database. | N/A — this one should be *absent* in production, not present. |

**Not yet introduced by this codebase**, but implied by the MFA/encryption
design: there is currently exactly one secret (`AUTH_SECRET`) doing double
duty as both the session-signing key and the symmetric encryption key for
every encrypted-at-rest field (delivery OTPs, buyer tokens, NIN/BVN, Meta
tokens, and now MFA secrets). Rotating it invalidates every live session
AND makes every existing ciphertext undecryptable in the same stroke —
there is no separate `ENCRYPTION_KEY`. This is a real operational
constraint to plan around (a key-rotation runbook does not exist yet),
not a new vulnerability — the risk is operational (losing this value
permanently loses access to all encrypted data), not an exposure risk.

## Incident response — starting points, not a full runbook

- **Suspected compromised admin account**: bump that admin's
  `sessionVersion` (invalidates every existing session cookie instantly —
  see `bumpSessionVersion` in `src/lib/session.ts`) and, if they have MFA
  enrolled, have a `SUPER_ADMIN` reset it from `/dashboard/admin/security`
  so the old TOTP secret and recovery codes stop working too. Force a
  password reset. Review `AdminAuditLog` for that `adminId` for anything
  they did while compromised — nothing here is auto-reverted.
- **Suspected `AUTH_SECRET` leak**: this is the worst case given the
  single-secret design above — rotating it logs out every user AND
  destroys access to every encrypted-at-rest value (see above). There is
  no partial mitigation; treat this as a "stop and plan carefully, don't
  just rotate it reflexively" situation, and expect a backfill/migration
  project, not a quick fix.
- **Suspected Paystack webhook/transfer abuse**: check
  `/api/webhooks/paystack`'s signature-verification logs first (a forged
  webhook without a valid HMAC signature is rejected before touching any
  state) and `AdminAuditLog` for the specific action types involved
  (`FORCE_RELEASE`, `FORCE_REFUND`, `CREDIT_WALLET`/`DEBIT_WALLET`). Every
  wallet/escrow state change is attributable to either a webhook event or
  a specific admin's action — there is no code path that moves money
  without leaving one of these two trails.
- **A stuck withdrawal or refund reported by a user**: check
  `PayoutRequest.status` / `EscrowTransaction.refundStatus` directly
  before assuming anything is lost — `/api/cron/reconcile-refunds`
  resolves most of these automatically within its staleness window (see
  above), and manually re-running that endpoint (with the correct
  `CRON_SECRET` bearer token) is the fastest way to force an immediate
  recheck rather than waiting for the next scheduled run.
- No error-monitoring/alerting service (Sentry or equivalent) is wired up
  as of this review — failures are currently visible only in Vercel's own
  function logs. Until that exists, there is no automated signal that any
  of the above has even happened; this is a named gap, not a solved
  problem, and should be treated as a prerequisite for relying on "we'll
  notice" as part of any incident-response plan.

## Production deployment checklist

1. Confirm every variable in the table above is set in Vercel's
   **Production** environment specifically (not just Preview/Development).
2. Apply the pending Prisma migration (`prisma migrate deploy`) against
   the production database **before** deploying code that depends on its
   new columns/tables — not after.
3. Confirm `PAYSTACK_SECRET_KEY` / `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY` are
   the live (`sk_live_...` / `pk_live_...`) keys, not test keys — switching
   between them requires no code change (confirmed in a prior review), so
   this is purely an environment-variable check.
4. Run the full verification suite one more time immediately before
   deploying: `npx tsc --noEmit`, `npx eslint src --max-warnings=0`,
   `npm run build`, `node scripts/mfa-security-tests.js`, and — only
   against a genuinely isolated database, never production —
   `node scripts/security-audit-tests.js`.
5. After deploying, confirm `/api/version` reports the expected commit
   SHA (used by prior sessions' deploy-verification routine), then watch
   `/api/cron/reconcile-refunds` and `/api/cron/auto-release` fire
   successfully on their next scheduled run.
6. Assign real `adminRole` values to existing admins and have them enroll
   in MFA (see the dual-approval section above) — do this promptly after
   deploy, not as an afterthought; until it happens every admin is
   implicitly `SUPER_ADMIN` and MFA is not enforced for anyone.
7. If anything in step 4 fails, do not deploy — fix it first. If
   something breaks after deploying anyway, see "Deployment & rollback"
   above for how to move traffic back to the previous version.
