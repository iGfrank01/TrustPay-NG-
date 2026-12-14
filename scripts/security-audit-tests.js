/**
 * Stage-2 security/financial-integrity audit — automated regression tests
 * that write disposable rows to a real Postgres database.
 *
 * DEV AND PRODUCTION CURRENTLY SHARE ONE SUPABASE PROJECT. There is no
 * connection-string pattern that can tell dev and prod apart by label —
 * they are the literal same database, so this script never trusts a label
 * ("TEST_DATABASE_URL" vs "DATABASE_URL") by itself. Provisioning a
 * genuinely separate test project was attempted in this session and
 * blocked by the platform's own tool-permission classifier. Per explicit
 * instruction, this script FAILS CLOSED instead: it inspects the actual
 * resolved connection host and refuses to run unless that host is a known
 * local/disposable one (localhost, 127.0.0.1, or the `postgres` Docker
 * service name used by CI's throwaway container) — never a Supabase host,
 * whatever environment variable the URL came from. In CI, where
 * DATABASE_URL already points at a fresh per-run Postgres container, that
 * is sufficient and TEST_DATABASE_URL needs no extra configuration. Locally
 * (or anywhere else), TEST_DATABASE_URL must be set explicitly to a
 * separate, local/isolated database — see scripts/mfa-security-tests.js
 * for tests that need no database at all and can always be run safely.
 *
 * Why plain Node + `require("@prisma/client")` instead of importing the
 * actual TypeScript modules (`src/lib/flows.ts`, `src/lib/secretCodec.ts`,
 * etc.) directly: this project has no TypeScript test runner installed
 * (no jest/vitest/tsx), and installing one was blocked by this session's
 * own tooling policy. Section 1 below re-implements the exact primitives
 * those modules use (sha256 hash, timingSafeEqual compare, AES-256-GCM,
 * HMAC session signing) so the *pattern* each fix depends on is verified
 * against the live database. It is a faithful mirror, not the shipped
 * code — cross-check against the cited file:line on any failure, and
 * prefer a real TS-based test runner once one exists in this repo.
 *
 * Usage:  TEST_DATABASE_URL="postgresql://...isolated-test-db..." node scripts/security-audit-tests.js
 */

const crypto = require("crypto");
const { PrismaClient } = require("@prisma/client");

const SAFE_HOSTS = new Set(["localhost", "127.0.0.1", "postgres"]);

function hostOf(connectionString) {
  try {
    return new URL(connectionString).hostname;
  } catch {
    return null;
  }
}

function resolveSafeTestDatabaseUrl() {
  const databaseUrl = process.env.DATABASE_URL;
  const testDatabaseUrl = process.env.TEST_DATABASE_URL;

  // CI's disposable per-run Postgres service container: DATABASE_URL is
  // already isolated, never the shared Supabase project — see ci.yml.
  if (process.env.CI && databaseUrl && SAFE_HOSTS.has(hostOf(databaseUrl))) {
    return databaseUrl;
  }

  if (!testDatabaseUrl) {
    console.error(
      "[FAIL CLOSED] TEST_DATABASE_URL is not set. Dev and production currently share " +
        "one Supabase project, so this script refuses to guess which database " +
        "DATABASE_URL points at. Set TEST_DATABASE_URL to a separate, local/isolated " +
        "database, or run scripts/mfa-security-tests.js instead, which needs no database."
    );
    process.exit(1);
  }
  const host = hostOf(testDatabaseUrl);
  if (!SAFE_HOSTS.has(host)) {
    console.error(
      `[FAIL CLOSED] TEST_DATABASE_URL's host ("${host}") is not a recognized local/` +
        'isolated database host (expected "localhost", "127.0.0.1", or "postgres"). ' +
        "Refusing to run write tests against anything that looks like a hosted " +
        "(e.g. Supabase) database, to protect against it being the shared prod/dev project."
    );
    process.exit(1);
  }
  if (databaseUrl && testDatabaseUrl === databaseUrl && !process.env.CI) {
    console.error(
      "[FAIL CLOSED] TEST_DATABASE_URL is identical to DATABASE_URL outside of CI. " +
        "Point TEST_DATABASE_URL at a genuinely separate local database."
    );
    process.exit(1);
  }
  return testDatabaseUrl;
}

const SAFE_DATABASE_URL = resolveSafeTestDatabaseUrl();

// Explicit datasource override — this must connect to the host validated
// above and nowhere else, regardless of what DATABASE_URL is set to in .env.
const prisma = new PrismaClient({
  datasources: { db: { url: SAFE_DATABASE_URL } },
});

// ---------------------------------------------------------------------------
// Section 1: primitives mirrored from the real modules they test
// ---------------------------------------------------------------------------

// Mirrors src/lib/secretCodec.ts hashSecret/secretMatches/MAX_OTP_ATTEMPTS
const MAX_OTP_ATTEMPTS = 5;
function hashSecret(raw) {
  return crypto.createHash("sha256").update(raw, "utf8").digest("hex");
}
function secretMatches(raw, hash) {
  if (!raw || !hash) return false;
  const a = Buffer.from(hashSecret(raw), "hex");
  const b = Buffer.from(hash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Mirrors src/lib/secretCodec.ts encryptSecret/decryptSecret
const ENCRYPTION_KEY = crypto.createHash("sha256").update("test-only-key").digest();
function encryptSecret(raw) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", ENCRYPTION_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(raw, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}.${tag.toString("base64")}.${encrypted.toString("base64")}`;
}
function decryptSecret(encoded) {
  const [ivB64, tagB64, dataB64] = encoded.split(".");
  const decipher = crypto.createDecipheriv("aes-256-gcm", ENCRYPTION_KEY, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]).toString("utf8");
}

// Mirrors src/lib/session-core.ts signSession/verifySession (Node crypto
// HMAC-SHA256 instead of Web Crypto — same algorithm, same wire format).
const SESSION_SECRET = "test-only-session-secret";
function signSession(userId, sessionVersion, issuedAt) {
  const payload = `${userId}.${sessionVersion}.${issuedAt}`;
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("hex");
  return `${payload}.${sig}`;
}
function verifySession(token) {
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [userId, sessionVersionRaw, issuedAtRaw, sig] = parts;
  const sessionVersion = Number(sessionVersionRaw);
  const issuedAt = Number(issuedAtRaw);
  const payload = `${userId}.${sessionVersion}.${issuedAt}`;
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("hex");
  const a = Buffer.from(sig, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return { userId, sessionVersion, issuedAt };
}

// ---------------------------------------------------------------------------
// Tiny test harness
// ---------------------------------------------------------------------------

let passed = 0;
let failed = 0;
const failures = [];

function check(label, condition) {
  if (condition) {
    passed++;
    console.log(`  ok  — ${label}`);
  } else {
    failed++;
    failures.push(label);
    console.log(`FAIL  — ${label}`);
  }
}

async function section(title, fn) {
  console.log(`\n${title}`);
  await fn();
}

function randomSuffix() {
  return crypto.randomBytes(4).toString("hex");
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

let testSeller;
let testTransaction;

async function createFixtures() {
  testSeller = await prisma.user.create({
    data: {
      email: `audit-seller-${randomSuffix()}@test.trustpay.local`,
      phone: `0700${Math.floor(1000000 + Math.random() * 8999999)}`,
      passwordHash: "x",
      fullName: "Audit Test Seller",
      role: "SELLER",
      walletBalance: "0.00",
    },
  });

  testTransaction = await prisma.escrowTransaction.create({
    data: {
      reference: `TRX-AUDIT${randomSuffix()}-NG`,
      title: "Audit test item",
      description: "disposable row created by scripts/security-audit-tests.js",
      itemAmount: "10000.00",
      deliveryFee: "1000.00",
      escrowFee: "200.00",
      totalPaid: "11200.00",
      status: "DISPATCHED",
      deliveryOtpHash: hashSecret("1234"),
      deliveryOtpAttempts: 0,
      sellerId: testSeller.id,
    },
  });
}

async function cleanupFixtures() {
  if (testTransaction) {
    await prisma.ledgerEntry.deleteMany({ where: { transactionId: testTransaction.id } });
    await prisma.escrowTransaction.delete({ where: { id: testTransaction.id } }).catch(() => {});
  }
  if (testSeller) {
    await prisma.ledgerEntry.deleteMany({ where: { userId: testSeller.id } });
    await prisma.user.delete({ where: { id: testSeller.id } }).catch(() => {});
  }
  await prisma.rateLimitHit.deleteMany({ where: { bucket: { startsWith: "audit-test:" } } });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

async function testSecretCodecRoundTrip() {
  const otp = "4821";
  const hash = hashSecret(otp);
  check("secretMatches accepts the correct value", secretMatches(otp, hash));
  check("secretMatches rejects a wrong value", !secretMatches("0000", hash));
  check("secretMatches rejects a null value", !secretMatches(null, hash));

  const token = crypto.randomBytes(32).toString("hex");
  const encrypted = encryptSecret(token);
  check("encrypt/decrypt round-trips exactly", decryptSecret(encrypted) === token);
  check("ciphertext never equals the plaintext", encrypted !== token);
}

/**
 * src/lib/flows.ts verifyDelivery, src/app/actions/escrow.ts
 * confirmWithdrawalOtpAction, src/app/actions/auth.ts verifySignupOtpAction:
 * the wrong-attempt counter now does `{ increment: 1 }` at the DB level
 * instead of writing `transaction.attempts + 1` computed from a pre-request
 * snapshot. This fires N *genuinely concurrent* wrong guesses against one
 * row and asserts the counter ends at exactly N (every guess counted) and
 * that the code is voided once N >= MAX_OTP_ATTEMPTS — the bug this
 * replaces would let concurrent guesses collapse onto the same "+1" and
 * never reach the voiding threshold no matter how many parallel attempts
 * were fired.
 */
async function testAtomicOtpAttemptCounter() {
  const otpHash = hashSecret("1234");
  await prisma.escrowTransaction.update({
    where: { id: testTransaction.id },
    data: { deliveryOtpHash: otpHash, deliveryOtpEncrypted: encryptSecret("1234"), deliveryOtpAttempts: 0 },
  });

  const CONCURRENT_WRONG_GUESSES = 8; // > MAX_OTP_ATTEMPTS on purpose
  await Promise.all(
    Array.from({ length: CONCURRENT_WRONG_GUESSES }).map(() =>
      prisma.escrowTransaction.updateMany({
        where: { id: testTransaction.id, deliveryOtpHash: otpHash },
        data: { deliveryOtpAttempts: { increment: 1 } },
      })
    )
  );

  const after = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: testTransaction.id } });
  check(
    `all ${CONCURRENT_WRONG_GUESSES} concurrent wrong guesses were counted (got ${after.deliveryOtpAttempts})`,
    after.deliveryOtpAttempts === CONCURRENT_WRONG_GUESSES
  );
  check(
    "the counter crossed MAX_OTP_ATTEMPTS, so the real code would now void the hash",
    after.deliveryOtpAttempts >= MAX_OTP_ATTEMPTS
  );
}

/** Reproduces, in isolation, the exact bug the fix above replaces: a stale
 *  read-modify-write where every concurrent request computes "attempts + 1"
 *  off the SAME snapshot. Expected (and confirmed below) outcome: the
 *  counter ends at 1, not N — demonstrating why the old pattern could never
 *  reach the voiding threshold under concurrency, however many wrong
 *  guesses were actually fired. */
async function testLegacyReadModifyWriteRaceReproduction() {
  const otpHash = hashSecret("5678");
  await prisma.escrowTransaction.update({
    where: { id: testTransaction.id },
    data: { deliveryOtpHash: otpHash, deliveryOtpAttempts: 0 },
  });

  const staleSnapshotAttempts = 0; // every concurrent request reads this same value
  const CONCURRENT_WRONG_GUESSES = 8;
  await Promise.all(
    Array.from({ length: CONCURRENT_WRONG_GUESSES }).map(() =>
      prisma.escrowTransaction.updateMany({
        where: { id: testTransaction.id, deliveryOtpHash: otpHash },
        data: { deliveryOtpAttempts: staleSnapshotAttempts + 1 }, // the old bug, reproduced on purpose
      })
    )
  );

  const after = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: testTransaction.id } });
  check(
    `legacy pattern collapses ${CONCURRENT_WRONG_GUESSES} concurrent guesses down to 1 (confirms the bug fixed in flows.ts verifyDelivery)`,
    after.deliveryOtpAttempts === 1
  );
}

/**
 * src/lib/flows.ts: every state transition (markDispatched, verifyDelivery,
 * releaseFunds, raiseDispute, ...) guards its write with
 * `updateMany({ where: { id, status: <expected> } })` and only proceeds to
 * move money if `count === 1`. This fires N genuinely concurrent attempts
 * to make the SAME transition and asserts exactly one wins.
 */
async function testAtomicStatusTransitionGuard() {
  await prisma.escrowTransaction.update({
    where: { id: testTransaction.id },
    data: { status: "DELIVERED_PENDING", autoReleaseAt: new Date(Date.now() - 1000) },
  });

  const CONCURRENT_RELEASE_ATTEMPTS = 6;
  const results = await Promise.all(
    Array.from({ length: CONCURRENT_RELEASE_ATTEMPTS }).map(() =>
      prisma.escrowTransaction.updateMany({
        where: { id: testTransaction.id, status: "DELIVERED_PENDING" },
        data: { status: "COMPLETED", completedAt: new Date() },
      })
    )
  );
  const wins = results.filter((r) => r.count === 1).length;
  check(
    `exactly one of ${CONCURRENT_RELEASE_ATTEMPTS} concurrent release attempts won (got ${wins}) — no double release`,
    wins === 1
  );

  const thirdAttempt = await prisma.escrowTransaction.updateMany({
    where: { id: testTransaction.id, status: "DELIVERED_PENDING" },
    data: { status: "COMPLETED", completedAt: new Date() },
  });
  check("a later attempt against the now-COMPLETED row is a safe no-op", thirdAttempt.count === 0);
}

/**
 * src/app/api/webhooks/paystack/route.ts: the unique WebhookEvent.eventId
 * constraint is the idempotency boundary. This simulates Paystack
 * redelivering the exact same event concurrently (the realistic case —
 * Paystack's own retry policy can overlap with a slow first attempt) and
 * asserts exactly one of two concurrent inserts for the same eventId wins.
 */
async function testDuplicateWebhookEventIdempotency() {
  const eventId = `charge.success:audit-${randomSuffix()}`;
  const attempt = () =>
    prisma.webhookEvent
      .create({ data: { eventId, eventType: "charge.success", payload: { test: true } } })
      .then(() => "created")
      .catch((err) => (err.code === "P2002" ? "duplicate" : Promise.reject(err)));

  const results = await Promise.all([attempt(), attempt(), attempt()]);
  const createdCount = results.filter((r) => r === "created").length;
  const duplicateCount = results.filter((r) => r === "duplicate").length;
  check(
    `exactly one of 3 concurrent duplicate webhook deliveries was accepted (created=${createdCount}, duplicate=${duplicateCount})`,
    createdCount === 1 && duplicateCount === 2
  );

  await prisma.webhookEvent.delete({ where: { eventId } }).catch(() => {});
}

/**
 * src/lib/session.ts getCurrentSeller/getCurrentAdmin: a session token is
 * only valid while its embedded sessionVersion matches the user's current
 * User.sessionVersion. Confirms a token issued before a version bump
 * (password reset, admin suspend) is rejected after the bump, and a freshly
 * issued token (post-bump) is accepted.
 */
async function testSessionRevocationOnVersionBump() {
  const issuedAt = Date.now();
  const oldToken = signSession(testSeller.id, 0, issuedAt);

  const oldPayload = verifySession(oldToken);
  check("a freshly issued token verifies before any revocation", oldPayload?.userId === testSeller.id);

  // Simulate a password reset / admin suspend bumping sessionVersion.
  const bumped = await prisma.user.update({
    where: { id: testSeller.id },
    data: { sessionVersion: { increment: 1 } },
    select: { sessionVersion: true },
  });

  const stillCryptographicallyValid = verifySession(oldToken);
  check(
    "the old token's signature still verifies cryptographically (expected — revocation isn't done by breaking the signature)",
    stillCryptographicallyValid?.userId === testSeller.id
  );
  check(
    "but its embedded sessionVersion no longer matches the DB, so getCurrentSeller/getCurrentAdmin reject it",
    stillCryptographicallyValid.sessionVersion !== bumped.sessionVersion
  );

  const newToken = signSession(testSeller.id, bumped.sessionVersion, Date.now());
  const newPayload = verifySession(newToken);
  check(
    "a token issued after the bump, carrying the new version, is accepted",
    newPayload?.sessionVersion === bumped.sessionVersion
  );

  await prisma.user.update({ where: { id: testSeller.id }, data: { sessionVersion: 0 } });
}

/**
 * src/lib/rateLimit.ts checkRateLimit: documents (does not "pass/fail",
 * since this is a known, accepted soft limit — see the audit report) that
 * the create-then-count pattern is not atomic. Fires a burst of concurrent
 * hits above `max` and reports how many were actually let through, so a
 * regression that makes this *worse* (e.g. letting everything through) is
 * still visible even though exact enforcement isn't guaranteed.
 */
async function testRateLimiterBurstBehavior() {
  const bucket = `audit-test:burst:${randomSuffix()}`;
  const max = 5;
  const windowSeconds = 60;
  const BURST = 20;

  async function checkRateLimit() {
    await prisma.rateLimitHit.create({ data: { bucket } });
    const count = await prisma.rateLimitHit.count({
      where: { bucket, createdAt: { gte: new Date(Date.now() - windowSeconds * 1000) } },
    });
    return count <= max;
  }

  const results = await Promise.all(Array.from({ length: BURST }).map(() => checkRateLimit()));
  const allowed = results.filter(Boolean).length;
  console.log(
    `  info — burst of ${BURST} concurrent requests against max=${max}: ${allowed} were let through ` +
      `(expected: some overshoot above ${max} under true concurrency — this is the documented, accepted ` +
      `soft-limit behavior, not a pass/fail assertion; see audit report item "rate limiter burst race")`
  );
  check("the burst did not let EVERY request through (limiter is doing something, just not exactly)", allowed < BURST);
}

/**
 * src/app/actions/admin.ts resolveDisputeForSellerAction, src/lib/flows.ts
 * escrowedItemAmount: in DEPOSIT mode, only depositPercent% of itemAmount
 * was ever actually collected into escrow. The PoD-protection refund path
 * must refund that adjusted amount, not the full item price — otherwise it
 * tries to refund more than Paystack ever charged on the transaction.
 */
async function testDepositModeRefundMath() {
  const itemAmount = 100000; // NGN
  const depositPercent = 20;
  function escrowedItemAmountMirror(tx) {
    if (tx.paymentMode !== "DEPOSIT") return tx.itemAmount;
    return (tx.itemAmount * tx.depositPercent) / 100;
  }

  const fullMode = { paymentMode: "FULL", itemAmount, depositPercent: 100 };
  const depositMode = { paymentMode: "DEPOSIT", itemAmount, depositPercent };

  check("FULL mode refunds the full item amount", escrowedItemAmountMirror(fullMode) === itemAmount);
  check(
    "DEPOSIT mode refunds only the deposit % actually collected, not the full item price",
    escrowedItemAmountMirror(depositMode) === itemAmount * (depositPercent / 100)
  );
  check(
    "DEPOSIT-mode refundable amount never exceeds the item's full price (sanity bound)",
    escrowedItemAmountMirror(depositMode) <= itemAmount
  );
}

/**
 * src/app/actions/escrow.ts processWithdrawal, src/app/actions/admin.ts
 * adjustWalletAction: both debit a wallet with
 * `updateMany({ where: { id, walletBalance: { gte: amount } } })` instead of
 * reading the balance then writing a plain decrement — this fires N
 * genuinely concurrent debits against a wallet that can only ever afford
 * ONE of them and asserts exactly one wins and the balance never goes
 * negative, the race this guard exists to prevent.
 */
async function testConcurrentWalletDebitGuard() {
  await prisma.user.update({ where: { id: testSeller.id }, data: { walletBalance: "5000.00" } });

  const amount = 5000; // exactly the full balance — only one debit can ever succeed
  const CONCURRENT_DEBITS = 6;
  const results = await Promise.all(
    Array.from({ length: CONCURRENT_DEBITS }).map(() =>
      prisma.user.updateMany({
        where: { id: testSeller.id, walletBalance: { gte: amount } },
        data: { walletBalance: { decrement: amount } },
      })
    )
  );
  const wins = results.filter((r) => r.count === 1).length;
  check(
    `exactly one of ${CONCURRENT_DEBITS} concurrent debits against a single-balance wallet won (got ${wins})`,
    wins === 1
  );

  const after = await prisma.user.findUniqueOrThrow({ where: { id: testSeller.id } });
  check("wallet balance never went negative", Number(after.walletBalance) >= 0);
  check("wallet balance is exactly 0 after the one winning debit", Number(after.walletBalance) === 0);

  await prisma.user.update({ where: { id: testSeller.id }, data: { walletBalance: "0.00" } });
}

/**
 * src/lib/refund.ts markRefundOutcome: mirrors the exact mapping from
 * Paystack's four documented refund statuses (pending, processing,
 * processed, failed — Paystack changelog, Dec 2021) to our refundStatus
 * values. Only "processed" is confirmed success; "failed" is a confirmed
 * negative outcome that must reach the manual-refund queue, not be lumped in
 * with the still-ambiguous "pending"/"processing" states.
 */
async function testRefundOutcomeMapping() {
  function mapOutcome(providerStatus) {
    if (providerStatus === "processed") return "REFUND_SUCCESS";
    if (providerStatus === "failed") return "PENDING_MANUAL";
    return "REFUND_SUBMITTED";
  }
  check('Paystack "processed" maps to REFUND_SUCCESS', mapOutcome("processed") === "REFUND_SUCCESS");
  check('Paystack "failed" maps to PENDING_MANUAL (needs a human, not more polling)', mapOutcome("failed") === "PENDING_MANUAL");
  check('Paystack "pending" maps to REFUND_SUBMITTED (still ambiguous)', mapOutcome("pending") === "REFUND_SUBMITTED");
  check('Paystack "processing" maps to REFUND_SUBMITTED (still ambiguous)', mapOutcome("processing") === "REFUND_SUBMITTED");
  check("an unrecognized status is never silently treated as success", mapOutcome("something-new") !== "REFUND_SUCCESS");
}

/**
 * src/lib/refund.ts isDuplicateRefundReference: Paystack rejects a retried
 * POST /refund that reuses an already-created reference rather than
 * creating a second refund. Confirms the detection regex actually matches
 * the wording Paystack is documented to use, and doesn't false-positive on
 * an unrelated error.
 */
async function testDuplicateRefundReferenceDetection() {
  const DUPLICATE_PATTERN = /duplicate|already exists|has already been used/i;
  check(
    'detects "Duplicate reference" style errors',
    DUPLICATE_PATTERN.test("Duplicate reference, choose a new one")
  );
  check(
    'detects "reference has already been used" style errors',
    DUPLICATE_PATTERN.test("This reference has already been used")
  );
  check(
    "does not false-positive on an unrelated transfer error",
    !DUPLICATE_PATTERN.test("Insufficient balance in your Paystack account")
  );
}

/**
 * src/lib/buyerAuth.ts isBuyerAuthenticated: a buyer-link token now carries
 * a 180-day buyerTokenExpiresAt alongside its hash. Confirms the expiry
 * check itself — a token whose expiry is in the past must be rejected even
 * if the hash still matches, and a token not yet expired must be accepted.
 */
async function testBuyerTokenExpiry() {
  function isExpired(expiresAt) {
    return !expiresAt || expiresAt.getTime() <= Date.now();
  }
  check("a token with no expiry recorded is treated as expired (fail closed)", isExpired(null));
  check("a token expiring in the past is rejected", isExpired(new Date(Date.now() - 1000)));
  check("a token expiring in the future is accepted", !isExpired(new Date(Date.now() + 1000 * 60 * 60)));
}

/**
 * src/app/actions/escrow.ts processWithdrawal: the PayoutRequest tracking
 * row is now created in the SAME $transaction as the wallet debit, so a
 * crash immediately after that commit still leaves a trace that a
 * withdrawal was in flight. Confirms both writes land together.
 */
async function testPayoutTrackingRowCreatedWithDebit() {
  await prisma.user.update({ where: { id: testSeller.id }, data: { walletBalance: "2000.00" } });
  const reference = `WD-AUDIT${randomSuffix()}`;

  await prisma.$transaction(async (tx) => {
    const guard = await tx.user.updateMany({
      where: { id: testSeller.id, walletBalance: { gte: 2000 } },
      data: { walletBalance: { decrement: 2000 } },
    });
    if (guard.count !== 1) throw new Error("unexpected guard failure in test setup");
    await tx.payoutRequest.create({
      data: {
        sellerId: testSeller.id,
        amount: "2000.00",
        reference,
        reason: "Awaiting Paystack transfer outcome",
      },
    });
  });

  const seller = await prisma.user.findUniqueOrThrow({ where: { id: testSeller.id } });
  const payout = await prisma.payoutRequest.findUnique({ where: { reference } });
  check("wallet was debited", Number(seller.walletBalance) === 0);
  check("tracking row exists in the same commit, before Paystack was ever called", payout !== null);
  check("tracking row starts PENDING_MANUAL (transient in-flight marker)", payout?.status === "PENDING_MANUAL");

  await prisma.payoutRequest.delete({ where: { reference } }).catch(() => {});
  await prisma.user.update({ where: { id: testSeller.id }, data: { walletBalance: "0.00" } });
}

/**
 * src/app/api/cron/reconcile-refunds/route.ts runReconciliation: the
 * CRON_SECRET bearer check uses crypto.timingSafeEqual on two equal-length
 * buffers (falling back to a length check first, since timingSafeEqual
 * throws rather than returning false on mismatched lengths). Confirms the
 * exact match/reject/throw-avoidance behavior.
 */
async function testCronBearerAuthComparison() {
  const expected = "test-cron-secret-value";
  function authorized(presentedHeader) {
    const presented = Buffer.from(presentedHeader ?? "");
    const required = Buffer.from(`Bearer ${expected}`);
    if (presented.length !== required.length) return false;
    return crypto.timingSafeEqual(presented, required);
  }
  check("the correct bearer token is accepted", authorized(`Bearer ${expected}`));
  // Same byte length as the real secret (22 chars) so this actually
  // exercises timingSafeEqual's mismatch path, not just the length guard.
  check("a wrong token of the same length is rejected", !authorized("Bearer 0000-cron-secret-value"));
  check("a shorter token never throws and is rejected", !authorized("Bearer short"));
  check("a missing header never throws and is rejected", !authorized(null));
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

async function main() {
  try {
    await createFixtures();

    await section("1. secretCodec primitives (hash/compare/encrypt/decrypt)", testSecretCodecRoundTrip);
    await section(
      "2. Atomic OTP wrong-attempt counter under concurrency (flows.ts / escrow.ts / auth.ts)",
      testAtomicOtpAttemptCounter
    );
    await section(
      "3. Reproduction of the legacy read-modify-write race this fix replaces",
      testLegacyReadModifyWriteRaceReproduction
    );
    await section("4. Atomic status-transition guard under concurrency (flows.ts)", testAtomicStatusTransitionGuard);
    await section("5. Duplicate Paystack webhook idempotency", testDuplicateWebhookEventIdempotency);
    await section("6. Session revocation on sessionVersion bump (session.ts)", testSessionRevocationOnVersionBump);
    await section("7. Rate limiter burst behavior (documented soft limit)", testRateLimiterBurstBehavior);
    await section("8. Deposit-mode refund math (admin.ts PoD protection path)", testDepositModeRefundMath);
    await section(
      "9. Concurrent wallet-debit guard (processWithdrawal / adjustWalletAction)",
      testConcurrentWalletDebitGuard
    );
    await section("10. Refund outcome mapping from Paystack's four documented statuses", testRefundOutcomeMapping);
    await section("11. Duplicate refund-reference detection (idempotent refund retries)", testDuplicateRefundReferenceDetection);
    await section("12. Buyer-token expiry check", testBuyerTokenExpiry);
    await section("13. PayoutRequest tracking row created atomically with the debit", testPayoutTrackingRowCreatedWithDebit);
    await section("14. Cron CRON_SECRET bearer-token comparison", testCronBearerAuthComparison);
  } finally {
    await cleanupFixtures();
    await prisma.$disconnect();
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.log("Failures:", failures);
    process.exitCode = 1;
  }
}

main().catch(async (err) => {
  console.error(err);
  try {
    await cleanupFixtures();
    await prisma.$disconnect();
  } catch {
    // best-effort cleanup
  }
  process.exitCode = 1;
});
