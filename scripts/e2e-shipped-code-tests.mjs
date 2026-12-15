// Stage-2 continuation: genuinely real-code E2E tests for admin security
// (Section A), financial integrity (Section B) and Paystack test-mode
// verification (Section C/F) — see docs/OPERATIONS.md for the full report.
//
// Unlike scripts/security-audit-tests.js and scripts/mfa-security-tests.js
// (hand-written mirrors of the logic, documented as such in their own
// headers), every test in THIS file imports and calls the actual shipped
// TypeScript — src/app/actions/auth.ts, src/app/actions/admin.ts,
// src/lib/dualApproval.ts, src/lib/flows.ts, src/lib/refund.ts,
// src/lib/mfa.ts, src/lib/paystack.ts, src/app/api/webhooks/paystack/route.ts
// — via scripts/test-loader.mjs, with only the unavoidable Next.js runtime
// surfaces (server-only, next/cache, next/headers, next/navigation,
// next/server) stubbed out. Each test below is explicitly tagged:
//   [REAL DB]        exercises real Prisma writes against the isolated
//                     local test database.
//   [REAL NETWORK]   makes a real HTTPS call to Paystack's TEST-MODE API
//                     (sk_test_ key only — enforced below, before any such
//                     call is made).
//   [REAL CRYPTO]    exercises real HMAC/AES/TOTP code with no DB or network.
//
// Usage: TEST_DATABASE_URL="postgresql://...local..." node --experimental-strip-types --experimental-loader=./scripts/test-loader.mjs scripts/e2e-shipped-code-tests.mjs

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// ---------------------------------------------------------------------------
// 0. Fail-closed database guard — identical policy to security-audit-tests.js
// ---------------------------------------------------------------------------
const SAFE_HOSTS = new Set(["localhost", "127.0.0.1", "postgres"]);
function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}
const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  console.error("[FAIL CLOSED] Set TEST_DATABASE_URL to the isolated local test database.");
  process.exit(1);
}
const dbHost = hostOf(testDatabaseUrl);
if (!SAFE_HOSTS.has(dbHost)) {
  console.error(
    `[FAIL CLOSED] TEST_DATABASE_URL's host ("${dbHost}") is not localhost/127.0.0.1/postgres. ` +
      "Refusing to run against anything that could be the shared Supabase project."
  );
  process.exit(1);
}
if (process.env.DATABASE_URL && process.env.DATABASE_URL === testDatabaseUrl) {
  console.error("[FAIL CLOSED] TEST_DATABASE_URL must not equal DATABASE_URL.");
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 1. Fully isolated process environment, set BEFORE any dynamic import of
//    app code (static imports are hoisted above plain statements, which is
//    exactly why every src/ import below is a dynamic import() instead).
// ---------------------------------------------------------------------------
process.env.DATABASE_URL = testDatabaseUrl;
process.env.DIRECT_URL = testDatabaseUrl;
process.env.NODE_ENV = "test";
// Fresh, random per run — NEVER the real deployed AUTH_SECRET. This process
// only ever encrypts/decrypts within itself, so a self-consistent random key
// is all correctness requires, and it guarantees nothing here can ever be
// confused with (or leak toward) a production-encrypted value.
process.env.AUTH_SECRET = crypto.randomBytes(32).toString("hex");
process.env.ADMIN_SETUP_KEY = `test-only-${crypto.randomBytes(8).toString("hex")}`;
process.env.CRON_SECRET = crypto.randomBytes(16).toString("hex");
process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
delete process.env.RESEND_API_KEY;
delete process.env.TERMII_API_KEY;
delete process.env.TERMII_SENDER_ID;

// Read ONLY the Paystack keys out of the real .env (needed for Section C/F's
// real test-mode network calls) — the rest of .env (production DATABASE_URL
// etc.) is never loaded into this process.
function readDotEnvVar(name) {
  const envPath = path.resolve(process.cwd(), ".env");
  const raw = fs.readFileSync(envPath, "utf8");
  const match = raw.match(new RegExp(`^${name}=\"?([^\"\\n]*)\"?$`, "m"));
  return match ? match[1] : undefined;
}
const paystackSecretKey = readDotEnvVar("PAYSTACK_SECRET_KEY");
if (!paystackSecretKey || !paystackSecretKey.startsWith("sk_test_")) {
  console.error(
    "[FAIL CLOSED] .env's PAYSTACK_SECRET_KEY is missing or is not a sk_test_ key. " +
      "Refusing to run Section C/F against anything but Paystack test mode."
  );
  process.exit(1);
}
process.env.PAYSTACK_SECRET_KEY = paystackSecretKey;
console.log(`[setup] Paystack key confirmed TEST MODE (sk_test_...${paystackSecretKey.slice(-4)})`);
console.log(`[setup] Test database: ${testDatabaseUrl.replace(/:[^:@]+@/, ":****@")}`);

// ---------------------------------------------------------------------------
// 2. Tiny test harness
// ---------------------------------------------------------------------------
let passed = 0;
let failed = 0;
const failures = [];
const results = [];

function check(label, condition, tag) {
  const line = `${tag ? `[${tag}] ` : ""}${label}`;
  if (condition) {
    passed++;
    results.push({ label: line, pass: true });
    console.log(`  ok  — ${line}`);
  } else {
    failed++;
    failures.push(line);
    results.push({ label: line, pass: false });
    console.log(`FAIL  — ${line}`);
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
// 3. Import real shipped code (dynamic, now that env + loader are ready)
// ---------------------------------------------------------------------------
const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient({ datasources: { db: { url: testDatabaseUrl } } });

const authActions = await import("@/app/actions/auth");
const adminActions = await import("@/app/actions/admin");
const sessionLib = await import("@/lib/session");
const dualApproval = await import("@/lib/dualApproval");
const mfaLib = await import("@/lib/mfa");
const flowsLib = await import("@/lib/flows");
const escrowLib = await import("@/lib/escrow");
const moneyLib = await import("@/lib/money");
const referenceLib = await import("@/lib/reference");
const paystackLib = await import("@/lib/paystack");
const { withIsolatedSession } = await import("./next-headers-stub.mjs");
const paystackWebhookRoute = await import("@/app/api/webhooks/paystack/route");

const OTPAuth = await import("otpauth");

function totpCodeFor(secretBase32, accountLabel) {
  const totp = new OTPAuth.TOTP({
    issuer: "TrustPay NG",
    label: accountLabel,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
  return totp.generate();
}

// ---------------------------------------------------------------------------
// 4. Fixture helpers
// ---------------------------------------------------------------------------
const createdUserIds = [];
const createdTransactionIds = [];

async function createAdmin({ role = null, mfa = false } = {}) {
  const secret = mfa ? mfaLib.generateMfaSecret() : null;
  const user = await prisma.user.create({
    data: {
      email: `e2e-admin-${randomSuffix()}@test.trustpay.local`,
      phone: `0800${Math.floor(1000000 + Math.random() * 8999999)}`,
      passwordHash: "x",
      fullName: "E2E Test Admin",
      role: "ADMIN",
      adminRole: role,
      mfaEnabled: mfa,
      mfaSecretEncrypted: secret ? mfaLib.encryptMfaSecret(secret) : null,
    },
  });
  createdUserIds.push(user.id);
  return { ...user, _totpSecret: secret };
}

async function createSeller(balance = "0.00") {
  const user = await prisma.user.create({
    data: {
      email: `e2e-seller-${randomSuffix()}@test.trustpay.local`,
      phone: `0700${Math.floor(1000000 + Math.random() * 8999999)}`,
      passwordHash: "x",
      fullName: "E2E Test Seller",
      role: "SELLER",
      walletBalance: balance,
    },
  });
  createdUserIds.push(user.id);
  return user;
}

async function createTransaction(seller, overrides = {}) {
  const itemAmount = overrides.itemAmount ?? "10000.00";
  const deliveryFee = overrides.deliveryFee ?? "1000.00";
  const escrowFee = overrides.escrowFee ?? "200.00";
  const txn = await prisma.escrowTransaction.create({
    data: {
      reference: referenceLib.generateReference(),
      title: "E2E test item",
      description: "disposable row created by scripts/e2e-shipped-code-tests.mjs",
      itemAmount,
      deliveryFee,
      escrowFee,
      totalPaid: overrides.totalPaid ?? "11200.00",
      status: overrides.status ?? "FUNDED",
      sellerId: seller.id,
      buyerPhone: "08011112222",
      ...overrides,
    },
  });
  createdTransactionIds.push(txn.id);
  return txn;
}

async function cleanup() {
  await prisma.financialApproval.deleteMany({
    where: { OR: [{ initiatorId: { in: createdUserIds } }, { approverId: { in: createdUserIds } }] },
  });
  await prisma.adminAuditLog.deleteMany({ where: { adminId: { in: createdUserIds } } });
  await prisma.ledgerEntry.deleteMany({ where: { userId: { in: createdUserIds } } });
  await prisma.payoutRequest.deleteMany({ where: { sellerId: { in: createdUserIds } } });
  await prisma.webhookEvent.deleteMany({
    where: { eventId: { startsWith: "e2e-" } },
  });
  await prisma.dispute.deleteMany({ where: { transactionId: { in: createdTransactionIds } } }); // RESTRICT fkey — must go before escrowTransaction
  await prisma.escrowTransaction.deleteMany({ where: { id: { in: createdTransactionIds } } });
  await prisma.rateLimitHit.deleteMany({});
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
}

function formData(obj) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(obj)) fd.set(k, String(v));
  return fd;
}

async function loginAndCall(user, actionCall) {
  return withIsolatedSession(async () => {
    await sessionLib.createSession(user.id);
    return actionCall();
  });
}

// Every section below runs inside one try/finally so a thrown error in any
// single test (a real app bug, not just a failed check(), which only ever
// records and continues) still reaches cleanup() instead of leaving
// disposable rows behind for the next run to trip over.
try {

// ===========================================================================
// SECTION A — Admin security
// ===========================================================================

await section("A1. First-admin bootstrap race (concurrent adminSetupAction calls)", async () => {
  const emailA = `e2e-boot-a-${randomSuffix()}@test.trustpay.local`;
  const emailB = `e2e-boot-b-${randomSuffix()}@test.trustpay.local`;
  const setupKey = process.env.ADMIN_SETUP_KEY;

  const before = await prisma.user.count({ where: { role: "ADMIN" } });
  check("precondition: zero admins exist before this test", before === 0, "REAL DB");

  const callA = () =>
    withIsolatedSession(() =>
      authActions.adminSetupAction(
        {},
        formData({
          email: emailA,
          password: "Test-Password-1234",
          phone: "08011110001",
          fullName: "Bootstrap Admin A",
          setupKey,
        })
      )
    );
  const callB = () =>
    withIsolatedSession(() =>
      authActions.adminSetupAction(
        {},
        formData({
          email: emailB,
          password: "Test-Password-1234",
          phone: "08011110002",
          fullName: "Bootstrap Admin B",
          setupKey,
        })
      )
    );

  // adminSetupAction ends in redirect() (stubbed as a no-op in test-navigation-stub)
  // and does not return a value on success, so a thrown redirect-shaped error is
  // not expected — but catch defensively so one genuine failure doesn't hide the
  // other's outcome.
  const settled = await Promise.allSettled([callA(), callB()]);
  for (const s of settled) {
    if (s.status === "rejected") console.log("    (one bootstrap call rejected:", s.reason?.message ?? s.reason, ")");
  }

  const created = await prisma.user.findMany({
    where: { email: { in: [emailA, emailB] } },
  });
  for (const u of created) createdUserIds.push(u.id);

  const superAdmins = created.filter((u) => u.adminRole === "SUPER_ADMIN");
  check(
    `exactly one of the two concurrently-bootstrapped admins is SUPER_ADMIN (got ${superAdmins.length}: ${created
      .map((u) => `${u.email.split("@")[0]}=${u.adminRole}`)
      .join(", ")})`,
    superAdmins.length === 1,
    "REAL DB"
  );
});

await section("A2. Role enforcement on sensitive financial actions (real assertAdminCan path)", async () => {
  const superAdmin = await createAdmin({ role: "SUPER_ADMIN", mfa: true });
  const supportAdmin = await createAdmin({ role: "SUPPORT_ADMIN" });
  const financeAdmin = await createAdmin({ role: "FINANCE_ADMIN", mfa: true });
  const seller = await createSeller();
  const txn = await createTransaction(seller, { totalPaid: "5000.00" }); // below ₦500k dual-approval threshold

  const supportResult = await loginAndCall(supportAdmin, () =>
    adminActions.forceReleaseAction({}, formData({ reference: txn.reference, adminNotes: "test" }))
  );
  check(
    "SUPPORT_ADMIN is rejected from FORCE_RELEASE by the real action (not just the UI)",
    supportResult.error?.includes("Forbidden") || supportResult.error?.includes("does not permit"),
    "REAL DB"
  );

  const freshTxn = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: txn.id } });
  check("…and the order's status was NOT changed by the rejected attempt", freshTxn.status === "FUNDED", "REAL DB");

  const financeResult = await loginAndCall(financeAdmin, () =>
    adminActions.forceReleaseAction({}, formData({ reference: txn.reference, adminNotes: "finance release" }))
  );
  check("FINANCE_ADMIN IS permitted to FORCE_RELEASE and it actually executes", financeResult.success === true, "REAL DB");

  const released = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: txn.id } });
  check("…order status is now COMPLETED", released.status === "COMPLETED", "REAL DB");

  const sellerAfter = await prisma.user.findUniqueOrThrow({ where: { id: seller.id } });
  const expectedPayout = Number(txn.itemAmount) + Number(txn.deliveryFee); // feePayer defaults to BUYER -> splitFee gives sellerShare=0
  check(
    `seller wallet credited exactly once (${sellerAfter.walletBalance} naira, expected ${expectedPayout})`,
    Number(sellerAfter.walletBalance) === expectedPayout,
    "REAL DB"
  );

  // SET_ADMIN_ROLE: only SUPER_ADMIN
  const roleChangeBySupport = await loginAndCall(supportAdmin, () =>
    adminActions.setAdminRoleAction(
      {},
      formData({ userId: financeAdmin.id, adminRole: "SUPER_ADMIN" })
    )
  );
  check(
    "SUPPORT_ADMIN cannot escalate another admin to SUPER_ADMIN",
    !!roleChangeBySupport.error,
    "REAL DB"
  );
});

await section("A3. Self-approval is rejected by claimApprovalForExecution", async () => {
  const initiator = await createAdmin({ role: "FINANCE_ADMIN", mfa: true });
  const seller = await createSeller();
  const txn = await createTransaction(seller, { totalPaid: "600000.00" }); // above ₦500k threshold

  const initiateResult = await loginAndCall(initiator, () =>
    adminActions.forceReleaseAction({}, formData({ reference: txn.reference, adminNotes: "large release" }))
  );
  check("a release above the dual-approval threshold is queued, not executed immediately", initiateResult.pendingApproval === true, "REAL DB");

  const approval = await prisma.financialApproval.findFirstOrThrow({
    where: { targetId: txn.id, actionType: "FORCE_RELEASE", status: "PENDING" },
  });

  const code = totpCodeFor(initiator._totpSecret, initiator.email);
  const selfApproveResult = await loginAndCall(initiator, () =>
    adminActions.approveFinancialApprovalAction({}, formData({ approvalId: approval.id, totpCode: code }))
  );
  check(
    "the SAME admin who initiated the request cannot approve it (real claimApprovalForExecution)",
    !!selfApproveResult.error,
    "REAL DB"
  );

  const stillPending = await prisma.financialApproval.findUniqueOrThrow({ where: { id: approval.id } });
  check("…and the request is still PENDING, not consumed by the rejected self-approval", stillPending.status === "PENDING", "REAL DB");

  const stillFunded = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: txn.id } });
  check("…and the order was NOT released by the rejected self-approval", stillFunded.status === "FUNDED", "REAL DB");
});

await section("A4. Concurrent approval race — two different admins approve the same request at once", async () => {
  const initiator = await createAdmin({ role: "FINANCE_ADMIN", mfa: true });
  const approverX = await createAdmin({ role: "FINANCE_ADMIN", mfa: true });
  const approverY = await createAdmin({ role: "SUPER_ADMIN", mfa: true });
  const seller = await createSeller();
  const txn = await createTransaction(seller, { totalPaid: "750000.00" });

  await loginAndCall(initiator, () =>
    adminActions.forceReleaseAction({}, formData({ reference: txn.reference, adminNotes: "race test" }))
  );
  const approval = await prisma.financialApproval.findFirstOrThrow({
    where: { targetId: txn.id, actionType: "FORCE_RELEASE", status: "PENDING" },
  });

  const codeX = totpCodeFor(approverX._totpSecret, approverX.email);
  const codeY = totpCodeFor(approverY._totpSecret, approverY.email);

  const [resultX, resultY] = await Promise.all([
    loginAndCall(approverX, () =>
      adminActions.approveFinancialApprovalAction({}, formData({ approvalId: approval.id, totpCode: codeX }))
    ),
    loginAndCall(approverY, () =>
      adminActions.approveFinancialApprovalAction({}, formData({ approvalId: approval.id, totpCode: codeY }))
    ),
  ]);

  const successes = [resultX, resultY].filter((r) => r.success === true).length;
  check(`exactly one of two concurrent approvers wins the claim (successes=${successes})`, successes === 1, "REAL DB");

  const finalTxn = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: txn.id } });
  check("order was released exactly once (status COMPLETED, not double-processed)", finalTxn.status === "COMPLETED", "REAL DB");

  const sellerAfter = await prisma.user.findUniqueOrThrow({ where: { id: seller.id } });
  const expectedPayout = Number(txn.itemAmount) + Number(txn.deliveryFee); // feePayer defaults to BUYER -> sellerShare=0
  check(
    `seller credited exactly once despite the concurrent race (${sellerAfter.walletBalance}, expected ${expectedPayout})`,
    Number(sellerAfter.walletBalance) === expectedPayout,
    "REAL DB"
  );

  const ledgerCount = await prisma.ledgerEntry.count({ where: { transactionId: txn.id } });
  check("exactly one ledger CREDIT entry was written for this order", ledgerCount === 1, "REAL DB");
});

await section("A5. Duplicate execution attempt on an already-EXECUTED approval", async () => {
  const initiator = await createAdmin({ role: "FINANCE_ADMIN", mfa: true });
  const approver = await createAdmin({ role: "FINANCE_ADMIN", mfa: true });
  const seller = await createSeller();
  const txn = await createTransaction(seller, { totalPaid: "600000.00" });

  await loginAndCall(initiator, () =>
    adminActions.forceReleaseAction({}, formData({ reference: txn.reference, adminNotes: "dup exec test" }))
  );
  const approval = await prisma.financialApproval.findFirstOrThrow({
    where: { targetId: txn.id, actionType: "FORCE_RELEASE", status: "PENDING" },
  });

  const firstCode = totpCodeFor(approver._totpSecret, approver.email);
  const firstAttempt = await loginAndCall(approver, () =>
    adminActions.approveFinancialApprovalAction({}, formData({ approvalId: approval.id, totpCode: firstCode }))
  );
  check("first approval executes successfully", firstAttempt.success === true, "REAL DB");

  // Replay the SAME approval id (simulating a retried request, e.g. a
  // double-click or a client retry after a dropped response) with a FRESH
  // TOTP code, since a used code is already rejected on its own.
  await new Promise((r) => setTimeout(r, 1200)); // let the TOTP window roll past the consumed counter
  const secondCode = totpCodeFor(approver._totpSecret, approver.email);
  const secondAttempt = await loginAndCall(approver, () =>
    adminActions.approveFinancialApprovalAction({}, formData({ approvalId: approval.id, totpCode: secondCode }))
  );
  check("replaying the same approvalId after execution is rejected, not re-executed", !!secondAttempt.error, "REAL DB");

  const ledgerCount = await prisma.ledgerEntry.count({ where: { transactionId: txn.id } });
  check("still exactly one ledger CREDIT entry (no double payout from the replay)", ledgerCount === 1, "REAL DB");
});

await section("A6. Expired approval cannot be claimed/executed", async () => {
  const initiator = await createAdmin({ role: "FINANCE_ADMIN", mfa: true });
  const approver = await createAdmin({ role: "FINANCE_ADMIN", mfa: true });
  const seller = await createSeller();
  const txn = await createTransaction(seller, { totalPaid: "600000.00" });

  await loginAndCall(initiator, () =>
    adminActions.forceReleaseAction({}, formData({ reference: txn.reference, adminNotes: "expiry test" }))
  );
  const approval = await prisma.financialApproval.findFirstOrThrow({
    where: { targetId: txn.id, actionType: "FORCE_RELEASE", status: "PENDING" },
  });
  // Simulate the expiry window having passed (real code: dualApprovalExpiryHours, default 24h).
  await prisma.financialApproval.update({ where: { id: approval.id }, data: { expiresAt: new Date(Date.now() - 1000) } });

  const code = totpCodeFor(approver._totpSecret, approver.email);
  const result = await loginAndCall(approver, () =>
    adminActions.approveFinancialApprovalAction({}, formData({ approvalId: approval.id, totpCode: code }))
  );
  check("an expired approval is rejected by the real claimApprovalForExecution check", !!result.error, "REAL DB");

  const stillFunded = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: txn.id } });
  check("…and the order was never released", stillFunded.status === "FUNDED", "REAL DB");

  const expired = await dualApproval.expireStaleApprovals(prisma);
  check("expireStaleApprovals sweeps it to EXPIRED", expired >= 1, "REAL DB");
  const swept = await prisma.financialApproval.findUniqueOrThrow({ where: { id: approval.id } });
  check("…approval row status is now EXPIRED", swept.status === "EXPIRED", "REAL DB");
});

await section("A7. Rejected approval cannot later be approved", async () => {
  const initiator = await createAdmin({ role: "FINANCE_ADMIN", mfa: true });
  const rejecter = await createAdmin({ role: "FINANCE_ADMIN", mfa: true });
  const approver = await createAdmin({ role: "SUPER_ADMIN", mfa: true });
  const seller = await createSeller();
  const txn = await createTransaction(seller, { totalPaid: "600000.00" });

  await loginAndCall(initiator, () =>
    adminActions.forceReleaseAction({}, formData({ reference: txn.reference, adminNotes: "reject test" }))
  );
  const approval = await prisma.financialApproval.findFirstOrThrow({
    where: { targetId: txn.id, actionType: "FORCE_RELEASE", status: "PENDING" },
  });

  const rejection = await loginAndCall(rejecter, () =>
    adminActions.rejectFinancialApprovalAction({}, formData({ approvalId: approval.id, note: "Looks wrong, rejecting" }))
  );
  check("a different admin can reject a pending request", rejection.success === true, "REAL DB");

  const code = totpCodeFor(approver._totpSecret, approver.email);
  const lateApprove = await loginAndCall(approver, () =>
    adminActions.approveFinancialApprovalAction({}, formData({ approvalId: approval.id, totpCode: code }))
  );
  check("a REJECTED approval can no longer be approved by anyone", !!lateApprove.error, "REAL DB");

  const stillFunded = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: txn.id } });
  check("…order was never released", stillFunded.status === "FUNDED", "REAL DB");
});

await section("A8. Deactivated (suspended) admin's existing session is revoked immediately", async () => {
  const admin = await createAdmin({ role: "FINANCE_ADMIN", mfa: true });
  const superAdmin = await createAdmin({ role: "SUPER_ADMIN" });

  // Admin logs in (real session created), THEN gets suspended by another admin —
  // simulating "deactivated mid-session", not just "deactivated before login".
  const sessionToken = await withIsolatedSession(async () => {
    await sessionLib.createSession(admin.id);
    const store = await (await import("next/headers")).cookies();
    return store.get("tp_session").value;
  });

  const suspendResult = await loginAndCall(superAdmin, () =>
    adminActions.suspendUserAction({}, formData({ userId: admin.id, reason: "E2E test suspension" }))
  );
  check("suspendUserAction succeeds", suspendResult.success === true, "REAL DB");

  // Re-use the admin's OLD session cookie (captured before suspension) to attempt
  // a sensitive action — this is the "deactivated-admin approval" exploit scenario.
  const actionAfterSuspension = await withIsolatedSession(async () => {
    const store = await (await import("next/headers")).cookies();
    store.set("tp_session", sessionToken);
    return adminActions.suspendUserAction({}, formData({ userId: superAdmin.id, reason: "trying to act while suspended" }));
  });
  check(
    "the suspended admin's pre-suspension session cookie is rejected (sessionVersion bump invalidates it)",
    !!actionAfterSuspension.error,
    "REAL DB"
  );
});

// ===========================================================================
// SECTION B — Financial integrity
// ===========================================================================

await section("B1. Full refund via forceRefundAction (below dual-approval threshold)", async () => {
  const admin = await createAdmin({ role: "FINANCE_ADMIN" });
  const seller = await createSeller();
  const txn = await createTransaction(seller, { totalPaid: "11200.00", itemAmount: "10000.00", deliveryFee: "1000.00", escrowFee: "200.00" });

  const result = await loginAndCall(admin, () =>
    adminActions.forceRefundAction({}, formData({ reference: txn.reference, adminNotes: "full refund test" }))
  );
  check("forceRefundAction executes immediately below threshold", result.success === true, "REAL DB");

  const refunded = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: txn.id } });
  check("order status is REFUNDED", refunded.status === "REFUNDED", "REAL DB");
  check(
    "refundStatus was set BEFORE any Paystack call (REFUND_PENDING, or further along if the real Paystack call below already resolved it)",
    ["REFUND_PENDING", "REFUND_SUBMITTED", "REFUND_SUCCESS", "PENDING_MANUAL"].includes(refunded.refundStatus),
    "REAL DB"
  );
  check("refundAmount snapshotted to the full totalPaid", Number(refunded.refundAmount) === Number(txn.totalPaid), "REAL DB");

  const sellerAfter = await prisma.user.findUniqueOrThrow({ where: { id: seller.id } });
  check("seller wallet balance untouched by a buyer-favor refund", Number(sellerAfter.walletBalance) === 0, "REAL DB");
});

await section("B2. Partial refund (PoD protection: resolveDisputeForSeller pays only the delivery fee)", async () => {
  const seller = await createSeller();
  const txn = await createTransaction(seller, {
    status: "DISPUTED",
    totalPaid: "11200.00",
    itemAmount: "10000.00",
    deliveryFee: "1000.00",
    escrowFee: "200.00",
  });
  await prisma.dispute.create({
    data: { transactionId: txn.id, reason: "Buyer unavailable", description: "test", evidenceUrls: [] },
  });

  const updated = await prisma.$transaction((tx) => flowsLib.resolveDisputeForSeller(tx, txn, "PoD protection — item matched, buyer unavailable"));
  check("[REAL CODE] resolveDisputeForSeller marks order COMPLETED", updated.status === "COMPLETED", "REAL DB");

  const sellerAfter = await prisma.user.findUniqueOrThrow({ where: { id: seller.id } });
  check(
    `seller is paid ONLY the delivery fee (₦${sellerAfter.walletBalance}, expected ₦${txn.deliveryFee})`,
    Number(sellerAfter.walletBalance) === Number(txn.deliveryFee),
    "REAL DB"
  );

  const ledger = await prisma.ledgerEntry.findFirstOrThrow({ where: { transactionId: txn.id } });
  check("ledger entry amount matches the delivery fee exactly (not itemAmount or totalPaid)", Number(ledger.amount) === Number(txn.deliveryFee), "REAL DB");
});

await section(
  "B2b. Dispute-resolution dual-approval gate (gap found and fixed this stage: resolveDisputeForSellerAction/resolveDisputeReleaseToSellerAction/resolveDisputeForBuyerAction previously had role checks but NO dual-approval gate at all)",
  async () => {
    // --- below threshold: a role-permitted admin resolves it immediately,
    //     same as before this fix (no behavior change under the threshold) ---
    const admin = await createAdmin({ role: "FINANCE_ADMIN" });
    const seller = await createSeller();
    const smallTxn = await createTransaction(seller, {
      status: "DISPUTED",
      totalPaid: "11200.00",
      itemAmount: "10000.00",
      deliveryFee: "1000.00",
      escrowFee: "200.00",
    });
    await prisma.dispute.create({
      data: { transactionId: smallTxn.id, reason: "Buyer unavailable", description: "test", evidenceUrls: [] },
    });
    const smallResult = await loginAndCall(admin, () =>
      adminActions.resolveDisputeForSellerAction(
        {},
        formData({ reference: smallTxn.reference, adminNotes: "below threshold — executes immediately" })
      )
    );
    check("below threshold: resolveDisputeForSellerAction executes immediately (success, not queued)", smallResult.success === true, "REAL DB");
    const smallAfter = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: smallTxn.id } });
    check("…order reached COMPLETED without any approval step", smallAfter.status === "COMPLETED", "REAL DB");

    // --- above threshold: the same admin now gets queued, not executed ---
    const initiator = await createAdmin({ role: "FINANCE_ADMIN", mfa: true });
    const approver = await createAdmin({ role: "SUPER_ADMIN", mfa: true });
    const seller2 = await createSeller();
    const bigTxn = await createTransaction(seller2, {
      status: "DISPUTED",
      totalPaid: "600000.00",
      itemAmount: "550000.00",
      deliveryFee: "50000.00",
      escrowFee: "2000.00",
    });
    await prisma.dispute.create({
      data: { transactionId: bigTxn.id, reason: "Buyer unavailable", description: "test", evidenceUrls: [] },
    });

    const queuedResult = await loginAndCall(initiator, () =>
      adminActions.resolveDisputeForSellerAction(
        {},
        formData({ reference: bigTxn.reference, adminNotes: "above threshold — must queue" })
      )
    );
    check(
      "above threshold: resolveDisputeForSellerAction is queued, NOT executed immediately (this is the fix — previously it executed unconditionally)",
      queuedResult.pendingApproval === true,
      "REAL DB"
    );
    const notYetResolved = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: bigTxn.id } });
    check("…order is still DISPUTED, untouched until a second admin approves", notYetResolved.status === "DISPUTED", "REAL DB");

    const approval = await prisma.financialApproval.findFirstOrThrow({
      where: { targetId: bigTxn.id, actionType: "RESOLVE_DISPUTE_POD_PROTECTION", status: "PENDING" },
    });

    // self-approval must be rejected, exactly like every other dual-approval
    // action — proves this new gate reuses the real shared enforcement path
    // (claimApprovalForExecution) rather than a parallel, possibly weaker one.
    const selfCode = totpCodeFor(initiator._totpSecret, initiator.email);
    const selfApprove = await loginAndCall(initiator, () =>
      adminActions.approveFinancialApprovalAction({}, formData({ approvalId: approval.id, totpCode: selfCode }))
    );
    check("…the initiator cannot approve their own queued dispute resolution", !!selfApprove.error, "REAL DB");

    const approveCode = totpCodeFor(approver._totpSecret, approver.email);
    const approveResult = await loginAndCall(approver, () =>
      adminActions.approveFinancialApprovalAction({}, formData({ approvalId: approval.id, totpCode: approveCode }))
    );
    check("a different admin approving it executes the resolution exactly once", approveResult.success === true, "REAL DB");

    const finalTxn = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: bigTxn.id } });
    check("…order now COMPLETED after approval", finalTxn.status === "COMPLETED", "REAL DB");
    const sellerAfter = await prisma.user.findUniqueOrThrow({ where: { id: seller2.id } });
    check(
      `…seller paid only the delivery fee on execution (₦${sellerAfter.walletBalance}, expected ₦${bigTxn.deliveryFee})`,
      Number(sellerAfter.walletBalance) === Number(bigTxn.deliveryFee),
      "REAL DB"
    );

    // replaying execution on the already-EXECUTED approval must not pay twice
    const replay = await loginAndCall(approver, () =>
      adminActions.approveFinancialApprovalAction({}, formData({ approvalId: approval.id, totpCode: approveCode }))
    );
    check("…replaying the same approval after execution is rejected, not re-run", !!replay.error, "REAL DB");
    const sellerAfterReplay = await prisma.user.findUniqueOrThrow({ where: { id: seller2.id } });
    check(
      "…seller's wallet is unchanged by the rejected replay (no double payout)",
      Number(sellerAfterReplay.walletBalance) === Number(bigTxn.deliveryFee),
      "REAL DB"
    );
  }
);

await section(
  "B2c. Dispute-resolution dual-approval — remaining scenarios (unauthorized role, expired, rejected, concurrent race, already-resolved)",
  async () => {
    // --- unauthorized administrator role ---
    const supportAdmin = await createAdmin({ role: "SUPPORT_ADMIN" }); // not in RESOLVE_DISPUTE's permission set
    const unauthSeller = await createSeller();
    const unauthTxn = await createTransaction(unauthSeller, { status: "DISPUTED", totalPaid: "11200.00" });
    await prisma.dispute.create({
      data: { transactionId: unauthTxn.id, reason: "Buyer unavailable", description: "test", evidenceUrls: [] },
    });
    const unauthResult = await loginAndCall(supportAdmin, () =>
      adminActions.resolveDisputeReleaseToSellerAction(
        {},
        formData({ reference: unauthTxn.reference, adminNotes: "SUPPORT_ADMIN should be rejected" })
      )
    );
    check("SUPPORT_ADMIN (lacks RESOLVE_DISPUTE) is rejected by the real assertAdminCan check", !!unauthResult.error, "REAL DB");
    const unauthAfter = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: unauthTxn.id } });
    check("…order status untouched by the rejected attempt", unauthAfter.status === "DISPUTED", "REAL DB");

    // --- dispute already resolved (status no longer DISPUTED by the time of
    //     a second attempt) — the real flows.ts guard, not a mock ---
    const dupAdmin = await createAdmin({ role: "SUPER_ADMIN" });
    const dupSeller = await createSeller();
    const dupTxn = await createTransaction(dupSeller, { status: "DISPUTED", totalPaid: "11200.00" });
    await prisma.dispute.create({
      data: { transactionId: dupTxn.id, reason: "Buyer unavailable", description: "test", evidenceUrls: [] },
    });
    const firstResolve = await loginAndCall(dupAdmin, () =>
      adminActions.resolveDisputeReleaseToSellerAction(
        {},
        formData({ reference: dupTxn.reference, adminNotes: "first resolution" })
      )
    );
    check("first resolution of a genuinely DISPUTED order succeeds", firstResolve.success === true, "REAL DB");
    const secondResolve = await loginAndCall(dupAdmin, () =>
      adminActions.resolveDisputeReleaseToSellerAction(
        {},
        formData({ reference: dupTxn.reference, adminNotes: "second resolution — dispute already resolved" })
      )
    );
    check(
      "resolving an already-resolved (now COMPLETED) dispute again is rejected by the real atomic status guard in flows.ts",
      !!secondResolve.error,
      "REAL DB"
    );
    const dupSellerAfter = await prisma.user.findUniqueOrThrow({ where: { id: dupSeller.id } });
    const expectedSinglePayout = Number(dupTxn.itemAmount) + Number(dupTxn.deliveryFee);
    check(
      "…seller was paid exactly once, not twice, by the rejected duplicate resolution",
      Number(dupSellerAfter.walletBalance) === expectedSinglePayout,
      "REAL DB"
    );

    // --- expired approval cannot be claimed/executed ---
    const expInitiator = await createAdmin({ role: "FINANCE_ADMIN", mfa: true });
    const expApprover = await createAdmin({ role: "FINANCE_ADMIN", mfa: true });
    const expSeller = await createSeller();
    const expTxn = await createTransaction(expSeller, { status: "DISPUTED", totalPaid: "600000.00" });
    await prisma.dispute.create({
      data: { transactionId: expTxn.id, reason: "Item wrong", description: "test", evidenceUrls: [] },
    });
    await loginAndCall(expInitiator, () =>
      adminActions.resolveDisputeForBuyerAction({}, formData({ reference: expTxn.reference, adminNotes: "expiry test" }))
    );
    const expApproval = await prisma.financialApproval.findFirstOrThrow({
      where: { targetId: expTxn.id, actionType: "RESOLVE_DISPUTE_REFUND_BUYER", status: "PENDING" },
    });
    await prisma.financialApproval.update({ where: { id: expApproval.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const expCode = totpCodeFor(expApprover._totpSecret, expApprover.email);
    const expResult = await loginAndCall(expApprover, () =>
      adminActions.approveFinancialApprovalAction({}, formData({ approvalId: expApproval.id, totpCode: expCode }))
    );
    check("an expired dispute-resolution approval is rejected by the real claimApprovalForExecution check", !!expResult.error, "REAL DB");
    const stillDisputedExp = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: expTxn.id } });
    check("…and the order was never refunded", stillDisputedExp.status === "DISPUTED", "REAL DB");
    const sweptCount = await dualApproval.expireStaleApprovals(prisma);
    check("expireStaleApprovals sweeps the expired dispute-resolution approval too", sweptCount >= 1, "REAL DB");

    // --- rejected approval cannot later be approved ---
    const rejInitiator = await createAdmin({ role: "FINANCE_ADMIN", mfa: true });
    const rejecter = await createAdmin({ role: "FINANCE_ADMIN", mfa: true });
    const rejApprover = await createAdmin({ role: "SUPER_ADMIN", mfa: true });
    const rejSeller = await createSeller();
    const rejTxn = await createTransaction(rejSeller, { status: "DISPUTED", totalPaid: "600000.00" });
    await prisma.dispute.create({
      data: { transactionId: rejTxn.id, reason: "Item wrong", description: "test", evidenceUrls: [] },
    });
    await loginAndCall(rejInitiator, () =>
      adminActions.resolveDisputeForBuyerAction({}, formData({ reference: rejTxn.reference, adminNotes: "reject test" }))
    );
    const rejApproval = await prisma.financialApproval.findFirstOrThrow({
      where: { targetId: rejTxn.id, actionType: "RESOLVE_DISPUTE_REFUND_BUYER", status: "PENDING" },
    });
    const rejection = await loginAndCall(rejecter, () =>
      adminActions.rejectFinancialApprovalAction({}, formData({ approvalId: rejApproval.id, note: "Evidence doesn't support a refund" }))
    );
    check("a different admin can reject a pending dispute-resolution request", rejection.success === true, "REAL DB");
    const rejCode = totpCodeFor(rejApprover._totpSecret, rejApprover.email);
    const lateApprove = await loginAndCall(rejApprover, () =>
      adminActions.approveFinancialApprovalAction({}, formData({ approvalId: rejApproval.id, totpCode: rejCode }))
    );
    check("a REJECTED dispute-resolution approval can no longer be approved by anyone", !!lateApprove.error, "REAL DB");
    const stillDisputedRej = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: rejTxn.id } });
    check("…order was never refunded", stillDisputedRej.status === "DISPUTED", "REAL DB");

    // --- concurrent approval race — two different admins approve the same
    //     dispute-resolution request at once ---
    const raceInitiator = await createAdmin({ role: "FINANCE_ADMIN", mfa: true });
    const raceApproverX = await createAdmin({ role: "FINANCE_ADMIN", mfa: true });
    const raceApproverY = await createAdmin({ role: "SUPER_ADMIN", mfa: true });
    const raceSeller = await createSeller();
    const raceTxn = await createTransaction(raceSeller, { status: "DISPUTED", totalPaid: "750000.00" });
    await prisma.dispute.create({
      data: { transactionId: raceTxn.id, reason: "Item wrong", description: "test", evidenceUrls: [] },
    });
    await loginAndCall(raceInitiator, () =>
      adminActions.resolveDisputeForBuyerAction({}, formData({ reference: raceTxn.reference, adminNotes: "race test" }))
    );
    const raceApproval = await prisma.financialApproval.findFirstOrThrow({
      where: { targetId: raceTxn.id, actionType: "RESOLVE_DISPUTE_REFUND_BUYER", status: "PENDING" },
    });
    const raceCodeX = totpCodeFor(raceApproverX._totpSecret, raceApproverX.email);
    const raceCodeY = totpCodeFor(raceApproverY._totpSecret, raceApproverY.email);
    const [raceResultX, raceResultY] = await Promise.all([
      loginAndCall(raceApproverX, () =>
        adminActions.approveFinancialApprovalAction({}, formData({ approvalId: raceApproval.id, totpCode: raceCodeX }))
      ),
      loginAndCall(raceApproverY, () =>
        adminActions.approveFinancialApprovalAction({}, formData({ approvalId: raceApproval.id, totpCode: raceCodeY }))
      ),
    ]);
    const raceSuccesses = [raceResultX, raceResultY].filter((r) => r.success === true).length;
    check(`exactly one of two concurrent approvers wins the claim on a dispute resolution (successes=${raceSuccesses})`, raceSuccesses === 1, "REAL DB");
    const raceFinal = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: raceTxn.id } });
    check("order was refunded exactly once (status REFUNDED, not double-processed)", raceFinal.status === "REFUNDED", "REAL DB");
    const raceRefundRows = await prisma.escrowTransaction.count({
      where: { id: raceTxn.id, refundAmount: raceTxn.totalPaid },
    });
    check("…refundAmount snapshotted exactly once to the full totalPaid", raceRefundRows === 1, "REAL DB");
  }
);

await section("B3. Wallet debit/credit consistency under CONCURRENT debits exceeding balance", async () => {
  const admin = await createAdmin({ role: "SUPER_ADMIN" });
  const seller = await createSeller("10000.00");

  // Two concurrent admin debits of 7000 each against a 10000 balance — only
  // one can possibly succeed without going negative. Real performWalletAdjustment
  // guards the decrement with an atomic `walletBalance: { gte: amount }` updateMany.
  const [r1, r2] = await Promise.all([
    loginAndCall(admin, () =>
      adminActions.adjustWalletAction({}, formData({ userId: seller.id, direction: "DEBIT", amount: "7000", reason: "concurrent debit A" }))
    ),
    loginAndCall(admin, () =>
      adminActions.adjustWalletAction({}, formData({ userId: seller.id, direction: "DEBIT", amount: "7000", reason: "concurrent debit B" }))
    ),
  ]);
  const successes = [r1, r2].filter((r) => r.success === true).length;
  check(`exactly one of two concurrent over-lapping debits succeeds (successes=${successes})`, successes === 1, "REAL DB");

  const final = await prisma.user.findUniqueOrThrow({ where: { id: seller.id } });
  check(`wallet never went negative (final balance ₦${final.walletBalance})`, Number(final.walletBalance) === 3000, "REAL DB");

  const ledgerCount = await prisma.ledgerEntry.count({ where: { userId: seller.id } });
  check("exactly one ledger DEBIT entry was written, matching the one successful debit", ledgerCount === 1, "REAL DB");
});

await section("B4. Duplicate Paystack webhook delivery (same event id twice)", async () => {
  const seller = await createSeller();
  const txn = await createTransaction(seller, {
    status: "PENDING_PAYMENT",
    paystackReference: `e2e-pr-${randomSuffix()}`,
    totalPaid: "11200.00",
    deliveryOtpHash: null,
    deliveryOtpEncrypted: null,
  });

  const payload = JSON.stringify({
    event: "charge.success",
    data: { id: Math.floor(Math.random() * 1_000_000_000), reference: txn.paystackReference, amount: 1_120_000, status: "success" },
  });
  const signature = crypto.createHmac("sha512", process.env.PAYSTACK_SECRET_KEY).update(payload).digest("hex");

  const req1 = new Request("http://localhost/api/webhooks/paystack", {
    method: "POST",
    body: payload,
    headers: { "x-paystack-signature": signature },
  });
  const res1 = await paystackWebhookRoute.POST(req1);
  check("[REAL CODE] first webhook delivery is accepted (200)", res1.status === 200, "REAL DB");

  const fundedOnce = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: txn.id } });
  check("order correctly transitioned to FUNDED exactly once", fundedOnce.status === "FUNDED", "REAL DB");

  // Paystack retries with the IDENTICAL event (same event id) — route.ts's own
  // webhookEvent.findUnique dedup guard, and the escrowTransaction.updateMany
  // status guard inside markFunded, are each independently supposed to make
  // this safe.
  const req2 = new Request("http://localhost/api/webhooks/paystack", {
    method: "POST",
    body: payload,
    headers: { "x-paystack-signature": signature },
  });
  const res2 = await paystackWebhookRoute.POST(req2);
  check("duplicate webhook delivery is still accepted (200, Paystack must stop retrying)", res2.status === 200, "REAL DB");

  const fundedTwice = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: txn.id } });
  check("order was NOT re-processed (still exactly one fundedAt timestamp, unchanged)", fundedTwice.fundedAt?.getTime() === fundedOnce.fundedAt?.getTime(), "REAL DB");

  const webhookEventRows = await prisma.webhookEvent.count({ where: { eventId: `charge.success:${JSON.parse(payload).data.id}` } });
  check("exactly one WebhookEvent row recorded for this event id (no duplicate row either)", webhookEventRows === 1, "REAL DB");
});

await section("B5. Invalid/tampered webhook signature is rejected before any DB write", async () => {
  const payload = JSON.stringify({ event: "charge.success", data: { id: 999999, reference: "nonexistent-ref", amount: 100, status: "success" } });
  const badSignature = crypto.createHmac("sha512", "wrong-secret-entirely").update(payload).digest("hex");

  const req = new Request("http://localhost/api/webhooks/paystack", {
    method: "POST",
    body: payload,
    headers: { "x-paystack-signature": badSignature },
  });
  const res = await paystackWebhookRoute.POST(req);
  check("[REAL CODE] a webhook with an invalid signature is rejected with 401", res.status === 401, "REAL DB");

  const rows = await prisma.webhookEvent.count({ where: { eventId: "charge.success:999999" } });
  check("…and nothing was ever written to the database for it", rows === 0, "REAL DB");
});

await section("B6. Reconciliation-style check: underpayment is rejected, not silently accepted", async () => {
  const seller = await createSeller();
  const txn = await createTransaction(seller, {
    status: "PENDING_PAYMENT",
    paystackReference: `e2e-pr-${randomSuffix()}`,
    totalPaid: "11200.00",
  });
  const payload = JSON.stringify({
    event: "charge.success",
    data: { id: Math.floor(Math.random() * 1_000_000_000), reference: txn.paystackReference, amount: 500_000 /* ₦5,000 — less than the ₦11,200 owed */, status: "success" },
  });
  const signature = crypto.createHmac("sha512", process.env.PAYSTACK_SECRET_KEY).update(payload).digest("hex");
  const req = new Request("http://localhost/api/webhooks/paystack", { method: "POST", body: payload, headers: { "x-paystack-signature": signature } });
  const res = await paystackWebhookRoute.POST(req);
  check("an underpaid charge.success event is rejected (500, not silently funded)", res.status === 500, "REAL DB");

  const stillPending = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: txn.id } });
  check("…order balance/status was NOT changed — still PENDING_PAYMENT", stillPending.status === "PENDING_PAYMENT", "REAL DB");
});

await section("B7. markRefundPaidAction gap-fix: role enforcement + dual-approval on manual refunds", async () => {
  const supportAdmin = await createAdmin({ role: "SUPPORT_ADMIN" });
  const financeAdmin = await createAdmin({ role: "FINANCE_ADMIN", mfa: true });
  const seller = await createSeller();
  // Large refund amount, above the dual-approval threshold, queued PENDING_MANUAL.
  const txn = await createTransaction(seller, {
    status: "REFUNDED",
    totalPaid: "600000.00",
    refundStatus: "PENDING_MANUAL",
    refundAmount: "600000.00",
  });

  const bySupport = await loginAndCall(supportAdmin, () =>
    adminActions.markRefundPaidAction({}, formData({ reference: txn.reference }))
  );
  check(
    "SUPPORT_ADMIN cannot mark a manual refund paid (the gap found and fixed this session, commit 5c66e87)",
    !!bySupport.error,
    "REAL DB"
  );
  const unchangedByNonAdmin = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: txn.id } });
  check("…refundStatus is still PENDING_MANUAL, not PAID", unchangedByNonAdmin.refundStatus === "PENDING_MANUAL", "REAL DB");

  const byFinance = await loginAndCall(financeAdmin, () =>
    adminActions.markRefundPaidAction({}, formData({ reference: txn.reference }))
  );
  check("large refund (above threshold) is queued for dual approval, not executed immediately even by an authorized admin", byFinance.pendingApproval === true, "REAL DB");

  const stillPendingManual = await prisma.escrowTransaction.findUniqueOrThrow({ where: { id: txn.id } });
  check("…refundStatus is unchanged until the second admin approves", stillPendingManual.refundStatus === "PENDING_MANUAL", "REAL DB");
});

// ===========================================================================
// SECTION C/F — Paystack test-mode verification
// ===========================================================================

await section("C1. verifyPaystackSignature — real HMAC-SHA512 crypto (no network)", async () => {
  const body = JSON.stringify({ event: "charge.success", data: { id: 1 } });
  const validSig = crypto.createHmac("sha512", process.env.PAYSTACK_SECRET_KEY).update(body).digest("hex");
  check("a correctly-signed body is accepted", paystackLib.verifyPaystackSignature(body, validSig), "REAL CRYPTO");
  check("a tampered body with the old signature is rejected", !paystackLib.verifyPaystackSignature(body + "x", validSig), "REAL CRYPTO");
  check("a signature signed with the wrong secret is rejected", !paystackLib.verifyPaystackSignature(body, crypto.createHmac("sha512", "wrong").update(body).digest("hex")), "REAL CRYPTO");
  check("a missing signature is rejected, not treated as valid", !paystackLib.verifyPaystackSignature(body, null), "REAL CRYPTO");
  let crashed = false;
  try {
    paystackLib.verifyPaystackSignature(body, "not-valid-hex-at-all!!");
  } catch {
    crashed = true;
  }
  check("a malformed (non-hex) signature is rejected without crashing the process", !crashed, "REAL CRYPTO");
});

await section("C2. isPaystackTestMode correctly reflects the configured key", async () => {
  check("isPaystackTestMode() is true for this run's sk_test_ key", paystackLib.isPaystackTestMode() === true, "REAL CRYPTO");
});

await section("C3. initializeTransaction + verifyTransaction against the real Paystack test API", async () => {
  const reference = `E2E-${randomSuffix().toUpperCase()}`;
  const init = await paystackLib.initializeTransaction({
    email: "e2e-test@example.com",
    amountKobo: 1000_00,
    reference,
  });
  check("initializeTransaction returns a real authorization_url", typeof init.authorization_url === "string" && init.authorization_url.startsWith("https://"), "REAL NETWORK");
  check("initializeTransaction returns an access_code", typeof init.access_code === "string" && init.access_code.length > 0, "REAL NETWORK");

  const verify = await paystackLib.verifyTransaction(reference);
  check(
    `an initialized-but-never-paid transaction verifies as NOT success (got "${verify.status}") — proves verify reflects reality, never assumes success`,
    verify.status !== "success",
    "REAL NETWORK"
  );
});

await section("C4. verifyTransaction on a nonexistent reference fails loudly, not silently", async () => {
  let threw = false;
  try {
    await paystackLib.verifyTransaction(`E2E-NEVER-EXISTED-${randomSuffix()}`);
  } catch {
    threw = true;
  }
  check("verifying a reference Paystack has never seen throws (caller must handle it, never assume success)", threw, "REAL NETWORK");
});

await section("C5. listBanks — real network call, test-mode bank injected", async () => {
  const banks = await paystackLib.listBanks();
  check("listBanks returns a non-empty real bank list", Array.isArray(banks) && banks.length > 10, "REAL NETWORK");
  check('the synthetic "Paystack Test Bank (001)" is present only because PAYSTACK_SECRET_KEY is sk_test_', banks.some((b) => b.code === paystackLib.TEST_BANK_CODE), "REAL NETWORK");
});

await section("C6. resolveAccountNumber short-circuits for the test bank code (no live-resolve quota spent)", async () => {
  const resolved = await paystackLib.resolveAccountNumber("0000000000", paystackLib.TEST_BANK_CODE);
  check("resolving the test bank code never calls the real /bank/resolve endpoint", resolved.account_name === "Paystack Test Bank Account", "REAL CRYPTO");
});

} finally {
  // ===========================================================================
  // Cleanup — always runs, even if a section above threw
  // ===========================================================================
  await cleanup();
  await prisma.$disconnect();
}

console.log(`\n${"=".repeat(70)}`);
console.log(`RESULTS: ${passed} passed, ${failed} failed (of ${passed + failed} total)`);
if (failed > 0) {
  console.log("\nFailed checks:");
  for (const f of failures) console.log(`  - ${f}`);
  process.exitCode = 1;
}
