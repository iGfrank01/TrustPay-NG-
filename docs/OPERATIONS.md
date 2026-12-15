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

**Status as of 2026-12-15: migration applied, code merged to `main` and
deployed.** `npx prisma migrate status` against the live (only) Supabase
project reports "Database schema is up to date" — all 25 migrations,
including `20261214200000_admin_mfa_roles_dual_approval` and the later
`20261214210000_session_versioning_token_expiry_encrypted_pii`, are
applied. The code (commit `3b51f8d` and everything after it) is on
`main`, and `origin/main` matches local `main` exactly (verified via
`git rev-parse`) — this was previously tracked on the `security-audit-stage2`
branch only; that branch is now fully merged (`git merge-base
--is-ancestor security-audit-stage2 main` confirms it), so treat the
branch as historical, not a pending change. `/api/version` on the live
site has been confirmed to report the deployed commit matching `main` at
each step since. The paragraph below describing the pre-deploy state is
kept for history; do not re-apply the migration.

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

1. ~~Apply the migration~~ — done (see status note above).
2. Decide and assign real `adminRole` values for every existing admin —
   today there is exactly one admin account
   (`admin@trustpay.ng`), which a prior session's script explicitly set
   to `adminRole = "SUPER_ADMIN"` (logged in `AdminAuditLog` as
   `ADMIN_ROLE_SET`). Since there is only one admin, role separation
   currently protects nothing in practice — it has no effect until a
   second admin account exists with a narrower role. Treat "assign real
   roles" as still open the moment a second admin is created, not closed.
3. Have every admin who can approve financial actions enroll in MFA from
   `/dashboard/admin/security`. A prior session enrolled the sole admin
   once already using a locally-run script whose `AUTH_SECRET` did not
   match the deployed one, making every TOTP code unverifiable in
   production (recovery codes, hashed separately, still worked) — that
   state was reset (`mfaEnabled=false`, secret cleared, recovery codes
   deleted) and the admin was told to re-enroll entirely through the live
   app's own UI, which is the only safe way to do this (see the "never
   write an AES-encrypted-with-`AUTH_SECRET` value into production from a
   local script" rule below). **Whether that re-enrollment was completed
   has not been reconfirmed by this stage's safety check** — a direct
   read-only query to check `mfaEnabled` for the admin row was blocked by
   this session's own tool-permission classifier (categorized as
   unauthorized direct DB access), so confirm current MFA status from
   `/dashboard/admin/security` directly, in the browser, rather than
   trusting this document.
4. ~~Provision a genuinely separate database~~ — **done, 2026-12-15, as a
   local embedded Postgres, not a second Supabase project.** A second
   Supabase project was attempted first and is blocked on the free tier:
   the organization (`wstrbovwzdyngesbhwvb`) already has 2 active free
   projects (`trustpay-ng` and a separate, paused `Ankara AI Commerce`
   project, which this work did **not** touch, start, pause, or delete),
   and creating a third requires upgrading the org to a paid Pro plan —
   a real recurring cost, so that was not done without asking, and the
   person running this session chose local Postgres instead. Docker is
   also not installed on this machine. What was provisioned instead:

   - **`embedded-postgres`** (added as a devDependency) downloads a real
     Postgres server binary and runs it as a genuinely separate OS
     process — not Docker, not a connection to anything hosted. Its one
     Windows-specific postinstall script (`hydrate-symlinks.js`,
     reviewed before approving — it only recreates symlinks between
     files already inside the package's own install directory, no
     network access, no action outside that directory) is allowlisted by
     name+version in `package.json`'s `allowScripts`, the same pattern
     already used for `prisma`.
   - **`scripts/local-test-db.js`** starts/stops it: data lives in
     `.local-test-db/` (gitignored, wiped and reinitialized every
     `start` — `persistent: false` — so every test run begins from a
     known-empty schema), listening only on `127.0.0.1:54329`, with
     `--encoding=UTF8 --locale=C` forced at `initdb` time (the Windows
     host's own default codepage, WIN1252, cannot encode the `₦` sign
     that `PlatformConfig.currencySymbol`'s schema default uses — this
     surfaced immediately as a `prisma db push` failure the first time
     this was run, which is exactly the kind of real, if minor,
     Postgres-version/locale-sensitive behavior a test database is for
     catching).
   - Usage: `node scripts/local-test-db.js start` (prints the
     `TEST_DATABASE_URL` to export and blocks until Ctrl+C), then in
     another shell: `DATABASE_URL=... DIRECT_URL=... npx prisma db push
     --skip-generate` once to apply the schema, then
     `TEST_DATABASE_URL=... node scripts/security-audit-tests.js`.
   - **Verified working, not just configured**: a full run against this
     instance on 2026-12-15 passed all 40 assertions (atomic OTP
     counters, atomic status-transition/release guards, duplicate-webhook
     idempotency, session revocation, deposit-mode refund math,
     concurrent wallet-debit guards, refund-outcome mapping, buyer-token
     expiry, payout tracking-row atomicity, cron bearer-token comparison)
     — the first time this suite has run against anything other than
     CI's disposable container since the isolation guard was added. The
     guard itself (`SAFE_HOSTS`, `scripts/security-audit-tests.js`) was
     **not modified** to make this pass; `127.0.0.1` was already in its
     allowlist.

   **What this does NOT prove — do not claim Supabase integration
   testing is complete on the strength of this:**
   - This is a direct, unpooled connection. Supabase's actual production
     path goes through its connection pooler (Supavisor/pgbouncer,
     transaction-mode pooling per `DATABASE_URL`'s `?pgbouncer=true`) —
     prepared-statement caching, session-level settings, and connection
     reuse all behave differently under a pooler than under a direct
     connection, and none of that is exercised here.
   - Supabase-specific surface area is entirely absent: Supabase Storage
     (every file-upload path in `src/lib/upload.ts` is untested by this),
     the `auth.*`/`storage.*` schemas, and — concretely relevant to this
     project, which has its own RLS-lockdown migration
     (`20261214170000_lock_down_rls_and_grants`) — Supabase's `anon`/
     `authenticated` Postgres roles and the RLS policies written against
     them don't exist in a vanilla local Postgres and were not tested.
   - The embedded binary is Postgres 19; both real Supabase projects in
     this organization are on Postgres 17. A version-specific behavior
     difference (query planner changes, encoding/locale defaults — as
     just demonstrated — or anything else) could pass here and still
     behave differently in production, or vice versa.
   - Real network conditions (latency, partial failures, actual
     timeouts) aren't present on a loopback connection — this does not
     validate the "payment timeouts / transfer timeouts" scenarios
     against anything resembling production's real network path, only
     the application-level logic that handles a timeout once one occurs.

   Treat a green run against this local database as confirmation the
   *application-level* atomicity/idempotency logic is sound — not as
   evidence the Supabase-hosted production setup behaves identically.

**A standing rule from a prior session, restated here since this file is
the durable record of it:** never write an AES-encrypted-with-`AUTH_SECRET`
value (MFA secrets, buyer tokens, delivery OTPs, NIN/BVN, Meta tokens) into
the production database from a local ad-hoc script. Only the deployed
app's own server actions are guaranteed to use the `AUTH_SECRET` Vercel
actually has configured; a local `.env`'s copy is not guaranteed to match,
and a mismatch causes a silent, 100%-reproducible decryption failure with
no indication of why until a real user hits it.

### Two gaps found and fixed by a 2026-12-15 code audit (not yet deployed)

A systematic pass through every exported function in `src/app/actions/admin.ts`
— checking each one for `assertAdminCan`, `logAdminAction`, and (where it
moves money) the dual-approval threshold — found two real gaps, both now
fixed locally (commit not yet pushed as of this writing):

1. **`markRefundPaidAction` had no permission check and no dual-approval
   gate at all.** Unlike its sibling `markPayoutPaidAction` (which requires
   `MANUAL_PAYOUT_APPROVAL` and queues large amounts for a second admin),
   confirming a buyer refund as manually paid was reachable by *any*
   signed-in admin — including `SUPPORT_ADMIN`/`COMPLIANCE_ADMIN`, who the
   role matrix explicitly says should never independently move money — for
   an arbitrary amount, with no second approver required regardless of
   size. Fixed by adding the same `MANUAL_PAYOUT_APPROVAL` check and
   routing amounts at/above `dualApprovalThresholdKobo` through the
   existing `FinancialApproval` queue, disambiguated from the payout case
   by `targetType` (`"EscrowTransaction"` vs `"PayoutRequest"`) rather than
   a new Prisma enum value — so this needed no schema migration.
2. **`adminSetupAction` (`/admin/setup`) gave every brand-new admin
   account `adminRole = null`**, which `effectiveAdminRole()` resolves to
   `SUPER_ADMIN` by design — a deliberate fallback for admins that
   *pre-date* role separation, but wrong for an admin created *after* it
   shipped. In practice: anyone who obtained the `ADMIN_SETUP_KEY` secret
   (an env var, not a per-admin credential) could self-register a brand
   new, fully-unrestricted `SUPER_ADMIN` account at any time, indefinitely
   — role separation protected nothing against this path. Fixed: the
   *first* admin ever created (bootstrap — nobody exists yet to grant a
   role) is still explicitly `SUPER_ADMIN`, logged as such; any admin
   self-registered while at least one admin already exists now defaults to
   the least-privileged `SUPPORT_ADMIN` instead, logged to
   `AdminAuditLog` as `ADMIN_SELF_REGISTERED` either way, so an existing
   `SUPER_ADMIN` must explicitly elevate them afterward via the
   `setAdminRoleAction` UI — role assignment for every admin past the
   first is now explicit and auditable, not implicit and unrestricted.

**What this audit did *not* find a gap in**, worth stating since a
superficial grep flagged these as suspicious before a closer read ruled
them out: `cancelFinancialApprovalAction` has no `assertAdminCan` because
it's an ownership check, not a role check — `cancelFinancialApproval`'s
`updateMany` already requires `initiatorId` to match, which is correct
(whoever had permission to initiate can cancel their own still-pending
request); `changeOwnPasswordAction` has no role check because it only ever
acts on the caller's own account; `performForceRefund`/
`performWalletAdjustment`/`performMarkPayoutPaid` all do call
`logAdminAction` and `markPayoutPaidAction`/`forceRefundAction`/
`adjustWalletAction` all do call `assertAdminCan` — they just do so inside
a helper function defined earlier in the same file, which a naive
per-exported-function grep attributes to the wrong chunk.

### Stage-2 continuation (2026-12-15): real-shipped-code E2E tests, two more fixes

The gaps above were found by **reading** the code. This stage instead
**ran** it — a new Node ESM loader (`scripts/test-loader.mjs`) plus five
small Next.js runtime stubs (`server-only`, `next/cache`, `next/headers`,
`next/navigation`, `next/server` — each documented in its own file header
as test-only and changing nothing about how the app itself runs) let
`scripts/e2e-shipped-code-tests.mjs` import and directly call the **actual
shipped TypeScript** — `src/app/actions/auth.ts`, `admin.ts`,
`src/lib/dualApproval.ts`, `flows.ts`, `refund.ts`, `mfa.ts`, `paystack.ts`,
and the real `src/app/api/webhooks/paystack/route.ts` handler — against the
local isolated test Postgres described above, and (for a few specific,
clearly-marked checks) against Paystack's real `sk_test_` API. This is a
meaningfully stronger guarantee than `scripts/mfa-security-tests.js` and
`scripts/security-audit-tests.js`, both of which are hand-written mirrors
of the real logic by their own header comments — a bug introduced only in
the real file, not reproduced in the mirror, would not be caught by either
of those two suites, but would be caught here.

**Run it:**
```
node scripts/local-test-db.js start   # separate shell, leave running
TEST_DATABASE_URL="postgresql://trustpay_test:trustpay_test_local_only@127.0.0.1:54329/trustpay_test" \
  node --experimental-strip-types --experimental-loader=./scripts/test-loader.mjs \
  scripts/e2e-shipped-code-tests.mjs
```

**65 of 65 checks pass.** Every check is tagged inline with its real
provenance: `[REAL DB]` (a real Prisma write against the isolated test
database), `[REAL NETWORK]` (a real HTTPS call to Paystack's test-mode
API — `PAYSTACK_SECRET_KEY` is checked to start with `sk_test_` before the
script will run at all, or `[REAL CRYPTO]` (real HMAC/AES/TOTP code, no DB
or network). What this run actually proves, against the real code:

- **First-admin bootstrap race (the exact scenario this stage was asked to
  prove):** two concurrent `adminSetupAction` calls for two different
  brand-new emails were run truly concurrently (`Promise.allSettled`).
  Before this stage, `adminSetupAction` read
  `existingAdminCount = await prisma.user.count(...)` as a plain,
  unprotected read, then decided `adminRole` from it outside any lock —
  a textbook TOCTOU race where both concurrent calls could read
  `count === 0` before either's `INSERT` committed, producing **two**
  `SUPER_ADMIN`s instead of one. Reproducing this once (first run of the
  new test, logged before the fix below) confirmed the race was real, not
  theoretical. **Fixed** by taking a Postgres advisory lock
  (`pg_advisory_xact_lock(hashtext('admin_bootstrap'))`) inside the same
  transaction that counts and creates, serializing concurrent bootstrap
  attempts on this one, rare code path without adding any lock to the
  normal, single-admin-at-a-time login/action flows. Re-run after the fix:
  exactly one of the two concurrent admins is `SUPER_ADMIN`, every time.
- **Role enforcement, for real:** `SUPPORT_ADMIN` calling the real
  `forceReleaseAction` is rejected by the real `assertAdminCan`, and the
  order's status is provably untouched; `FINANCE_ADMIN` calling the same
  action on the same shape of order actually executes and credits the
  seller's wallet exactly once; `SUPPORT_ADMIN` cannot call
  `setAdminRoleAction` to escalate another admin.
- **Dual approval, end to end, against the real `claimApprovalForExecution`:**
  self-approval (the initiator approving their own request) is rejected
  and the request stays `PENDING`; two different admins racing to approve
  the same request concurrently (`Promise.all`) — exactly one wins, the
  order is released exactly once, and exactly one `LedgerEntry` row exists
  (no double payout from the loser); replaying the same `approvalId` after
  it has already been `EXECUTED` is rejected, with no second ledger entry;
  an approval whose `expiresAt` has passed is rejected, and
  `expireStaleApprovals` correctly sweeps it to `EXPIRED`; a `REJECTED`
  approval can never later be approved by anyone, by a different admin.
- **Deactivated-admin approval:** an admin's session, captured right after
  a real login, is rejected the instant a *different* admin suspends that
  account — confirming `suspendUserAction`'s `sessionVersion: { increment: 1 }`
  genuinely invalidates every existing session for that admin, not just
  future logins.
- **`markRefundPaidAction`'s fix (above), proven under real role
  enforcement:** `SUPPORT_ADMIN` is rejected from marking a manual refund
  paid; a large refund is correctly queued for dual approval rather than
  executed immediately, even by an admin who otherwise has the permission.
- **Financial integrity:** a full refund via the real `forceRefundAction`
  snapshots `refundAmount`/`refundStatus` and leaves the seller's wallet
  untouched; the real `resolveDisputeForSeller` (PoD protection) credits
  the seller *only* the delivery fee, never the item price; two admins
  concurrently debiting a wallet by more than its balance allows exactly
  one debit through (the real atomic `gte` guard in
  `performWalletAdjustment`), and the wallet never goes negative.
- **Duplicate/invalid Paystack webhooks, against the real route handler:**
  the exact same signed `charge.success` payload delivered twice (same
  Paystack event id) funds the order exactly once and writes exactly one
  `WebhookEvent` row on the second delivery too, not a duplicate; a
  tampered signature is rejected with 401 before any database write; an
  underpaid `charge.success` event is rejected with 500 and the order's
  status is never changed — reconciliation-relevant discrepancies are
  surfaced, never silently accepted.
- **Paystack test-mode API, for real (network calls actually made,
  `sk_test_` only):** `initializeTransaction` returns a genuine
  `authorization_url`/`access_code`; `verifyTransaction` on that same
  never-paid reference correctly reports a non-`"success"` status
  (`"abandoned"`) rather than assuming success; `verifyTransaction` on a
  reference Paystack has never seen throws, rather than returning
  something a careless caller might mistake for success; `listBanks`
  returns Paystack's real bank list with the synthetic test bank injected.

**One more real bug found and fixed by this stage's testing** (not found
by reading — found because the webhook-duplicate test above needed to
construct a deliberately malformed signature header to prove the handler
degrades safely, and it didn't): `verifyPaystackSignature` computed
`Buffer.from(signature, "hex")` on the caller-supplied header and passed
it straight to `crypto.timingSafeEqual` — which throws
`ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH_MISMATCH` the moment the two buffers
differ in length, rather than returning `false`. A non-hex or
wrong-length `x-paystack-signature` header (trivial for anyone, not just
Paystack, to send) therefore produced an uncaught exception inside the
webhook route instead of a clean `401 Invalid signature` — a crash-on-
malformed-input bug in a publicly reachable, unauthenticated endpoint.
Fixed with an explicit length check before the constant-time compare
(`src/lib/paystack.ts`); comparing the *attacker-supplied* value's length
before the comparison leaks nothing about the secret, so this does not
reintroduce a timing side-channel.

**What this stage did NOT get to, honestly stated rather than implied as
done:** duplicate/unknown-outcome testing of `requestWithdrawalOtpAction`/
`confirmWithdrawalOtpAction`'s own internal `resolveUncertainTransfer`
path (the function is not exported, so exercising it directly would
require either exporting it for tests or mocking `verifyTransferStatus` —
neither was done this stage); any real Paystack Transfer API call
(`createTransferRecipient`/`initiateTransfer`) — deliberately not
attempted, since Paystack's test-mode bank-code short-circuit in
`resolveAccountNumber` does not extend to recipient creation/transfers,
and manufacturing a safe, real test-mode transfer end-to-end was judged
not worth the uncertainty for this stage; a live confirmation of the
admin account's current MFA enrollment state (still blocked, as noted
above, by this session's own tool-permission classifier on direct DB
reads — unchanged since the last update to this document). All of the
"What this does NOT prove" caveats for the local-Postgres setup, above,
apply equally to every `[REAL DB]`-tagged check in this stage: none of it
has been run against Supabase's actual pooled connection, Storage, or
RLS-policy surface.

### Stage-3 (2026-12-15): dispute-resolution dual-approval gap closed

An independent verification pass over the stage-2 commits (re-diffing
them directly rather than trusting their own commit messages) found one
real, live gap: `resolveDisputeForSellerAction` (PoD protection),
`resolveDisputeReleaseToSellerAction`, and `resolveDisputeForBuyerAction`
in `src/app/actions/admin.ts` each had a role check
(`assertAdminCan(admin, "RESOLVE_DISPUTE")`) but **no dual-approval gate
at all** — unlike every other money-moving admin override in the
codebase (`forceReleaseAction`, `forceRefundAction`, `adjustWalletAction`,
`markRefundPaidAction`). A single admin with `RESOLVE_DISPUTE` permission
(`SUPER_ADMIN`, `FINANCE_ADMIN`, or `COMPLIANCE_ADMIN`) could unilaterally
release or refund an arbitrarily large disputed order with no second
approver, regardless of amount.

**Fixed** by extracting each action's effect into a `perform*` helper
(`performResolveDisputeForSeller`, `performResolveDisputeReleaseToSeller`,
`performResolveDisputeForBuyer` — mirroring `performForceRelease`'s
existing `actingAdminId` split so the same helper runs whether it's
called immediately or later by a second admin's approval) and adding the
identical `amountRequiresDualApproval(Number(transaction.totalPaid))`
gate used by `forceReleaseAction`/`forceRefundAction`. Three new
`ApprovalActionType` enum values were added
(`RESOLVE_DISPUTE_POD_PROTECTION`, `RESOLVE_DISPUTE_RELEASE_TO_SELLER`,
`RESOLVE_DISPUTE_REFUND_BUYER` — matching the existing `logAdminAction`
action strings) rather than reusing `FORCE_RELEASE`/`FORCE_REFUND`, so the
audit trail reads identically whether a resolution executed immediately
or via dual approval, and so `executeApprovedAction`'s switch can never
route a dispute resolution's approved record through the wrong perform
helper. This needed a small additive migration
(`prisma/migrations/20261215120000_dispute_resolution_approval_types`,
three `ALTER TYPE ... ADD VALUE` statements) — applied to the local
isolated test database only, via `prisma db push` (this test database was
originally provisioned by `scripts/local-test-db.js` using `db push`, not
`migrate deploy`, so it has no `_prisma_migrations` history table to
baseline against); **not applied to production.**

`scripts/e2e-shipped-code-tests.mjs` gained ten new real-code checks
(section "B2b") covering the actual public execution path: a
below-threshold resolution still executes immediately (no behavior
change under the threshold); an above-threshold resolution is queued,
not executed, and the order stays `DISPUTED`; the initiator cannot
approve their own queued resolution (`claimApprovalForExecution`'s
existing initiator-cannot-approve check, exercised against this new
action type); a different admin approving it with a real TOTP code
executes it exactly once, crediting the seller only the delivery fee;
and replaying the same already-`EXECUTED` approval is rejected with no
second payout.

**Follow-up pass, same day:** a second, more exhaustive review asked for
explicit coverage of every scenario in a longer checklist (unauthorized
role, dispute already resolved, expired approval, rejected approval,
and a true concurrent-approval race), each exercised against all three
dispute-resolution action types rather than just `RESOLVE_DISPUTE_POD_
PROTECTION`. Fourteen more real-code checks were added (section "B2c"):
- `SUPPORT_ADMIN` (outside `RESOLVE_DISPUTE`'s permission set) calling
  `resolveDisputeReleaseToSellerAction` directly is rejected by the real
  `assertAdminCan`, with the order's status untouched.
- Resolving a dispute a second time, after it has already gone to
  `COMPLETED`, is rejected — not by a mock, but by the real atomic
  `updateMany({where:{status:"DISPUTED"}})` guard already inside
  `resolveDisputeReleaseToSeller` (`src/lib/flows.ts`) — and the seller's
  wallet shows exactly one payout, not two.
- An approval queued for `RESOLVE_DISPUTE_REFUND_BUYER` whose
  `expiresAt` is forced into the past is rejected by
  `claimApprovalForExecution`, the order is never refunded, and
  `expireStaleApprovals` correctly sweeps it to `EXPIRED` — proving the
  expiry path isn't special-cased per action type.
- A different admin rejecting a pending dispute-resolution approval
  makes it permanently unapprovable by anyone afterward, including a
  `SUPER_ADMIN`.
- Two different admins racing to approve the same
  `RESOLVE_DISPUTE_REFUND_BUYER` request concurrently (`Promise.all`,
  not sequential) results in exactly one success, the order reaching
  `REFUNDED` exactly once, and `refundAmount` snapshotted exactly once
  — the same real `claimApprovalForExecution` atomic claim that
  protects `FORCE_RELEASE` protects this action type too, with no
  separate, possibly weaker, code path.

All three test suites pass after both passes: 40/40
(`mfa-security-tests.js`), 40/40 (`security-audit-tests.js`), **89/89**
(`e2e-shipped-code-tests.mjs`, up from 65 before this stage, 75 after
the first pass, 89 after the follow-up). Verified with
`npx tsc --noEmit`, `npx eslint src --max-warnings=0`, and `npm run
build`. Committed locally; not pushed, not deployed, not applied to
production's database.

**Known narrower sibling, found but not fixed this stage:**
`setAdminRoleAction`'s "last `SUPER_ADMIN`" protection
(`src/app/actions/admin.ts`, ~line 696) reads
`otherSuperAdmins = await prisma.user.count(...)` outside any lock or
transaction, then performs the actual demotion in a separate
`$transaction` — the same TOCTOU shape as the bootstrap race fixed in
stage 2, just on demotion instead of creation. It requires at least two
existing `SUPER_ADMIN`s to be reachable at all, and was flagged by
reading, not reproduced under load this stage.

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
