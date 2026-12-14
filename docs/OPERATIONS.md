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

## Admin MFA & dual-approval for high-risk actions — not yet built

Force-release, force-refund, and large manual wallet adjustments
(`forceReleaseAction`, `forceRefundAction`, `adjustWalletAction` in
`src/app/actions/admin.ts`) currently require only a single authenticated
admin session (see `src/lib/session.ts` `getCurrentAdmin`) — there is no
second-factor challenge on login and no second-admin approval step before
an irreversible action executes, beyond the audit-log record
(`src/lib/audit.ts logAdminAction`) that is written after the fact.

This was deliberately **not** built in this pass: both TOTP-based MFA and a
dual-approval queue are meaningful schema and UX additions (a `pendingApprovals`
table, a second-admin-confirms flow, a TOTP secret column on `User`), and the
instructions for this audit were explicit that production schema migrations
need separate approval and that stability should not be risked by adding
untested new flows in the same pass as the financial-integrity work. What
exists today is the audit trail (`AdminAuditLog`) recording every high-risk
action's before/after state with the acting admin's id — sufficient to
detect and attribute misuse after the fact, not to prevent it in the
moment. Treat single-admin-can-force-refund-anything as a real, current
risk surface; adding MFA and/or dual approval is the recommended next
schema change, with its own migration and its own review.
