/**
 * Isolated unit tests for admin MFA, role separation, and dual-approval
 * (src/lib/mfa.ts, src/lib/adminRoles.ts, src/lib/dualApproval.ts).
 *
 * Deliberately touches NO database and NO network of any kind — this is
 * the "mocked database/provider operations" fallback the task explicitly
 * calls for when an isolated test database cannot be provisioned (blocked
 * in this session by the platform's own tool-permission classifier when
 * attempting to create a second Supabase project). Dev and prod currently
 * share one Supabase project, so scripts/security-audit-tests.js (which
 * DOES write disposable rows) must never run without an explicit,
 * distinct TEST_DATABASE_URL — see the guard at its top. This file needs
 * no such guard because it has nothing to guard: everything here is an
 * in-process mock.
 *
 * Why plain Node instead of importing the real .ts modules: this project
 * has no TypeScript test runner installed (no jest/vitest/tsx — installing
 * one was blocked by this session's own tooling policy), and several of
 * the real modules `import "server-only"`, which throws unconditionally
 * under plain Node's CommonJS resolution. This mirrors each module's exact
 * logic instead — a faithful mirror, not the shipped code. Cross-check
 * against the cited file:line on any failure, and prefer a real TS-based
 * test runner (or these same assertions ported into it) once one exists.
 * The TOTP section is the exception: it calls the REAL `otpauth` npm
 * package directly (the same one src/lib/mfa.ts uses), since that one
 * carries no server-only/TypeScript barrier.
 *
 * Usage: node scripts/mfa-security-tests.js
 */

const crypto = require("crypto");
const { randomBytes, scrypt: scryptCallback, timingSafeEqual } = crypto;
const { promisify } = require("util");
const OTPAuth = require("otpauth");

const scrypt = promisify(scryptCallback);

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

// ---------------------------------------------------------------------------
// Section 1: TOTP, via the real otpauth library (src/lib/mfa.ts's own
// dependency) — generateMfaSecret/buildEnrollmentQrDataUrl/verifyTotpCode.
// ---------------------------------------------------------------------------

function buildTotp(secretBase32, label) {
  return new OTPAuth.TOTP({
    issuer: "TrustPay NG",
    label,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
}

// Mirrors src/lib/mfa.ts verifyTotpCode exactly, including the
// afterCounter replay guard.
function verifyTotpCode(secretBase32, token, label, afterCounter) {
  const cleaned = token.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(cleaned)) return { valid: false, usedCounter: null };
  const totp = buildTotp(secretBase32, label);
  const timestamp = Date.now();
  const delta = totp.validate({ token: cleaned, timestamp, window: 1 });
  if (delta === null) return { valid: false, usedCounter: null };
  const counter = Math.floor(timestamp / 1000 / totp.period) + delta;
  if (afterCounter !== null && counter <= afterCounter) {
    return { valid: false, usedCounter: null };
  }
  return { valid: true, usedCounter: counter };
}

async function testTotpRoundTrip() {
  const secret = new OTPAuth.Secret({ size: 20 }).base32;
  const totp = buildTotp(secret, "admin@trustpay.ng");
  const code = totp.generate();

  const first = verifyTotpCode(secret, code, "admin@trustpay.ng", null);
  check("a freshly generated code verifies", first.valid === true);
  check("a verified code reports a usable counter", typeof first.usedCounter === "number");

  const wrong = verifyTotpCode(secret, "000000", "admin@trustpay.ng", null);
  check("an incorrect 6-digit code is rejected (astronomically unlikely false accept aside)", wrong.valid === false || code === "000000");

  const malformed = verifyTotpCode(secret, "12a456", "admin@trustpay.ng", null);
  check("a non-numeric code is rejected before even checking the algorithm", malformed.valid === false);

  const replay = verifyTotpCode(secret, code, "admin@trustpay.ng", first.usedCounter);
  check("the exact same code cannot be used twice (replay rejected via afterCounter)", replay.valid === false);

  const otherSecret = new OTPAuth.Secret({ size: 20 }).base32;
  const wrongSecretCheck = verifyTotpCode(otherSecret, code, "admin@trustpay.ng", null);
  check("a code generated under one secret does not verify under a different one", wrongSecretCheck.valid === false);
}

// ---------------------------------------------------------------------------
// Section 2: Recovery codes — mirrors src/lib/mfa.ts generateRecoveryCodes/
// hashRecoveryCode/recoveryCodeMatches, which reuse src/lib/password.ts's
// scrypt hasher (not the sha256 OTP hasher) because these are long-lived,
// bypass-everything credentials.
// ---------------------------------------------------------------------------

const KEY_LENGTH = 64;

async function hashPassword(password) {
  const salt = randomBytes(16);
  const derivedKey = await scrypt(password, salt, KEY_LENGTH);
  return `${salt.toString("hex")}:${derivedKey.toString("hex")}`;
}

async function verifyPassword(password, storedHash) {
  const [saltHex, hashHex] = storedHash.split(":");
  if (!saltHex || !hashHex) return false;
  const salt = Buffer.from(saltHex, "hex");
  const expected = Buffer.from(hashHex, "hex");
  const derivedKey = await scrypt(password, salt, KEY_LENGTH);
  return derivedKey.length === expected.length && timingSafeEqual(derivedKey, expected);
}

function normalizeRecoveryCode(code) {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function generateRecoveryCodes(count = 10) {
  return Array.from({ length: count }, () => {
    const raw = randomBytes(5).toString("hex").toUpperCase();
    return `${raw.slice(0, 5)}-${raw.slice(5, 10)}`;
  });
}

async function testRecoveryCodes() {
  const codes = generateRecoveryCodes();
  check("generates the requested count", codes.length === 10);
  check("all generated codes are unique", new Set(codes).size === 10);
  check("codes match the XXXXX-XXXXX shape", codes.every((c) => /^[0-9A-F]{5}-[0-9A-F]{5}$/.test(c)));

  const [code] = codes;
  const hash = await hashPassword(normalizeRecoveryCode(code));
  check("a correct recovery code verifies against its hash", await verifyPassword(normalizeRecoveryCode(code), hash));
  check(
    "the same code entered lowercase, with extra spaces, still verifies (normalization)",
    await verifyPassword(normalizeRecoveryCode(`  ${code.toLowerCase()}  `), hash)
  );
  check("a different recovery code is rejected", !(await verifyPassword(normalizeRecoveryCode(codes[1]), hash)));
  check("the hash never contains the plaintext code", !hash.includes(code));
}

// ---------------------------------------------------------------------------
// Section 3: Role separation — mirrors src/lib/adminRoles.ts's PERMISSIONS
// matrix and effectiveAdminRole's null-fallback. Cross-check this table
// against the real file whenever either changes.
// ---------------------------------------------------------------------------

const PERMISSIONS = {
  SUPER_ADMIN: new Set([
    "FORCE_RELEASE", "FORCE_REFUND", "WALLET_ADJUSTMENT", "MANUAL_PAYOUT_APPROVAL",
    "RESOLVE_DISPUTE", "SUSPEND_USER", "VERIFY_VENDOR", "SET_CUSTOM_FEE",
    "APPROVE_KYC", "EDIT_PLATFORM_CONFIG", "APPROVE_FINANCIAL_APPROVAL", "RESET_USER_PASSWORD",
  ]),
  FINANCE_ADMIN: new Set([
    "FORCE_RELEASE", "FORCE_REFUND", "WALLET_ADJUSTMENT", "MANUAL_PAYOUT_APPROVAL",
    "RESOLVE_DISPUTE", "APPROVE_FINANCIAL_APPROVAL",
  ]),
  COMPLIANCE_ADMIN: new Set(["RESOLVE_DISPUTE", "SUSPEND_USER", "APPROVE_KYC"]),
  SUPPORT_ADMIN: new Set(["SUSPEND_USER", "VERIFY_VENDOR"]),
};

function effectiveAdminRole(user) {
  return user.adminRole ?? "SUPER_ADMIN";
}

function adminCan(user, action) {
  return PERMISSIONS[effectiveAdminRole(user)].has(action);
}

async function testRoleSeparation() {
  check(
    "an admin row with no adminRole (every admin created before this feature) is SUPER_ADMIN-equivalent",
    effectiveAdminRole({ adminRole: null }) === "SUPER_ADMIN"
  );
  check(
    "...and therefore is never locked out of a sensitive action by this migration",
    adminCan({ adminRole: null }, "FORCE_RELEASE") === true
  );

  check("SUPPORT_ADMIN cannot force-release escrow", !adminCan({ adminRole: "SUPPORT_ADMIN" }, "FORCE_RELEASE"));
  check("SUPPORT_ADMIN cannot force-refund", !adminCan({ adminRole: "SUPPORT_ADMIN" }, "FORCE_REFUND"));
  check("SUPPORT_ADMIN cannot adjust wallets", !adminCan({ adminRole: "SUPPORT_ADMIN" }, "WALLET_ADJUSTMENT"));
  check("SUPPORT_ADMIN cannot approve manual payouts", !adminCan({ adminRole: "SUPPORT_ADMIN" }, "MANUAL_PAYOUT_APPROVAL"));
  check("SUPPORT_ADMIN CAN suspend an account (non-financial)", adminCan({ adminRole: "SUPPORT_ADMIN" }, "SUSPEND_USER"));

  check("FINANCE_ADMIN can force-release", adminCan({ adminRole: "FINANCE_ADMIN" }, "FORCE_RELEASE"));
  check("FINANCE_ADMIN can approve dual-approval requests", adminCan({ adminRole: "FINANCE_ADMIN" }, "APPROVE_FINANCIAL_APPROVAL"));
  check("FINANCE_ADMIN cannot edit platform config", !adminCan({ adminRole: "FINANCE_ADMIN" }, "EDIT_PLATFORM_CONFIG"));
  check("FINANCE_ADMIN cannot reset another admin's password", !adminCan({ adminRole: "FINANCE_ADMIN" }, "RESET_USER_PASSWORD"));

  check("COMPLIANCE_ADMIN can approve KYC", adminCan({ adminRole: "COMPLIANCE_ADMIN" }, "APPROVE_KYC"));
  check("COMPLIANCE_ADMIN cannot force-release (not a finance role)", !adminCan({ adminRole: "COMPLIANCE_ADMIN" }, "FORCE_RELEASE"));

  check("SUPER_ADMIN can do everything every other role can", [
    "FORCE_RELEASE", "FORCE_REFUND", "WALLET_ADJUSTMENT", "MANUAL_PAYOUT_APPROVAL",
    "RESOLVE_DISPUTE", "SUSPEND_USER", "VERIFY_VENDOR", "SET_CUSTOM_FEE", "APPROVE_KYC",
    "EDIT_PLATFORM_CONFIG", "APPROVE_FINANCIAL_APPROVAL", "RESET_USER_PASSWORD",
  ].every((action) => adminCan({ adminRole: "SUPER_ADMIN" }, action)));
}

// ---------------------------------------------------------------------------
// Section 4: Dual approval state machine — mirrors src/lib/dualApproval.ts
// against an in-memory mock store (no real DB). Exercises exactly the
// invariants the spec calls out: initiator != approver, no double
// execution under a race, no action after expiry/cancellation/rejection,
// and safe resume after a failed execution attempt by the SAME approver.
// ---------------------------------------------------------------------------

function makeMockApprovalStore(rows) {
  // Mirrors the subset of the Prisma API dualApproval.ts actually calls.
  return {
    financialApproval: {
      async updateMany({ where, data }) {
        let count = 0;
        for (const row of rows.values()) {
          if (where.id !== undefined && row.id !== where.id) continue;
          if (where.status !== undefined && row.status !== where.status) continue;
          if (where.initiatorId?.not !== undefined && row.initiatorId === where.initiatorId.not) continue;
          if (where.initiatorId !== undefined && typeof where.initiatorId === "string" && row.initiatorId !== where.initiatorId) continue;
          if (where.expiresAt?.gt !== undefined && !(row.expiresAt > where.expiresAt.gt)) continue;
          if (where.expiresAt?.lte !== undefined && !(row.expiresAt <= where.expiresAt.lte)) continue;
          Object.assign(row, data);
          count++;
        }
        return { count };
      },
      async findUnique({ where }) {
        return rows.get(where.id) ?? null;
      },
      async findUniqueOrThrow({ where }) {
        const row = rows.get(where.id);
        if (!row) throw new Error("not found");
        return row;
      },
    },
  };
}

// Mirrors src/lib/dualApproval.ts claimApprovalForExecution exactly.
async function claimApprovalForExecution(db, approvalId, approverId) {
  const now = new Date();
  const claim = await db.financialApproval.updateMany({
    where: { id: approvalId, status: "PENDING", expiresAt: { gt: now }, initiatorId: { not: approverId } },
    data: { status: "APPROVED", approverId, approvedAt: now },
  });
  if (claim.count === 1) return db.financialApproval.findUniqueOrThrow({ where: { id: approvalId } });

  const existing = await db.financialApproval.findUnique({ where: { id: approvalId } });
  if (!existing) throw new Error("Approval request not found");
  if (existing.status === "APPROVED" && existing.approverId === approverId) return existing;
  if (existing.initiatorId === approverId) {
    throw new Error("You initiated this request — a different admin must approve it");
  }
  if (existing.status === "PENDING" && existing.expiresAt <= now) {
    throw new Error("This approval request has expired");
  }
  throw new Error(`This request is already ${existing.status.toLowerCase()}`);
}

async function rejectFinancialApproval(db, approvalId, approverId, note) {
  const result = await db.financialApproval.updateMany({
    where: { id: approvalId, status: "PENDING", initiatorId: { not: approverId } },
    data: { status: "REJECTED", approverId, rejectedAt: new Date(), rejectionNote: note },
  });
  if (result.count !== 1) throw new Error("This request can no longer be rejected");
}

async function cancelFinancialApproval(db, approvalId, initiatorId) {
  const result = await db.financialApproval.updateMany({
    where: { id: approvalId, status: "PENDING", initiatorId },
    data: { status: "REJECTED", rejectedAt: new Date(), rejectionNote: "Cancelled by initiator" },
  });
  if (result.count !== 1) throw new Error("This request can no longer be cancelled");
}

function freshApproval(overrides = {}) {
  return {
    id: "approval-1",
    status: "PENDING",
    initiatorId: "admin-A",
    approverId: null,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    ...overrides,
  };
}

async function testDualApprovalSelfApprovalRejected() {
  const rows = new Map([["approval-1", freshApproval()]]);
  const db = makeMockApprovalStore(rows);
  let threw = false;
  try {
    await claimApprovalForExecution(db, "approval-1", "admin-A");
  } catch (err) {
    threw = /different admin/i.test(err.message);
  }
  check("the initiator cannot approve their own request", threw);
  check("the request is still PENDING after a rejected self-approval attempt", rows.get("approval-1").status === "PENDING");
}

async function testDualApprovalExpiredRejected() {
  const rows = new Map([["approval-1", freshApproval({ expiresAt: new Date(Date.now() - 1000) })]]);
  const db = makeMockApprovalStore(rows);
  let threw = false;
  try {
    await claimApprovalForExecution(db, "approval-1", "admin-B");
  } catch (err) {
    threw = /expired/i.test(err.message);
  }
  check("an approval cannot be claimed once its expiresAt has passed", threw);
}

async function testDualApprovalNoDoubleExecutionUnderRace() {
  const rows = new Map([["approval-1", freshApproval()]]);
  const db = makeMockApprovalStore(rows);

  // Simulate two admins racing to approve the same request "concurrently" —
  // both updateMany calls run against the same row before either succeeds,
  // exactly like two near-simultaneous requests hitting Postgres.
  const results = await Promise.allSettled([
    claimApprovalForExecution(db, "approval-1", "admin-B"),
    claimApprovalForExecution(db, "approval-1", "admin-C"),
  ]);
  const fulfilled = results.filter((r) => r.status === "fulfilled");
  const rejected = results.filter((r) => r.status === "rejected");
  check("exactly one of two concurrent approval attempts wins", fulfilled.length === 1);
  check("the other concurrent attempt is rejected, not silently ignored", rejected.length === 1);
  check("the winning approver is recorded correctly", rows.get("approval-1").approverId === fulfilled[0].value.approverId);
}

async function testDualApprovalResumeAfterFailedExecution() {
  const rows = new Map([["approval-1", freshApproval()]]);
  const db = makeMockApprovalStore(rows);

  const firstClaim = await claimApprovalForExecution(db, "approval-1", "admin-B");
  check("first claim succeeds and moves status to APPROVED", firstClaim.status === "APPROVED");

  // Simulate the real effect throwing after the claim (e.g. the Paystack
  // call inside performForceRefund) — the SAME approver retries.
  const resumed = await claimApprovalForExecution(db, "approval-1", "admin-B");
  check("the same approver can resume a stuck APPROVED request after a failed execution", resumed.id === "approval-1");

  let blocked = false;
  try {
    await claimApprovalForExecution(db, "approval-1", "admin-D");
  } catch (err) {
    blocked = /already approved/i.test(err.message);
  }
  check("a DIFFERENT admin can never take over an already-approved request", blocked);
}

async function testDualApprovalRejectAndCancel() {
  const rows = new Map([["approval-1", freshApproval()], ["approval-2", freshApproval({ id: "approval-2" })]]);
  const db = makeMockApprovalStore(rows);

  await rejectFinancialApproval(db, "approval-1", "admin-B", "Looks wrong");
  check("a second admin can reject a pending request", rows.get("approval-1").status === "REJECTED");

  let selfRejectBlocked = false;
  try {
    await rejectFinancialApproval(db, "approval-2", "admin-A", "trying to reject my own");
  } catch {
    selfRejectBlocked = true;
  }
  check("the initiator cannot reject (dismiss) their own request this way", selfRejectBlocked);

  await cancelFinancialApproval(db, "approval-2", "admin-A");
  check("the initiator CAN cancel their own still-pending request", rows.get("approval-2").status === "REJECTED");

  const rows2 = new Map([["approval-3", freshApproval({ id: "approval-3", status: "EXECUTED" })]]);
  const db2 = makeMockApprovalStore(rows2);
  let cancelAfterExecuteBlocked = false;
  try {
    await cancelFinancialApproval(db2, "approval-3", "admin-A");
  } catch {
    cancelAfterExecuteBlocked = true;
  }
  check("an already-EXECUTED request can never be cancelled after the fact", cancelAfterExecuteBlocked);
}

// ---------------------------------------------------------------------------

async function main() {
  await section("1. TOTP generation/verification/replay-rejection (real otpauth library)", testTotpRoundTrip);
  await section("2. Recovery code generation, hashing, and normalization", testRecoveryCodes);
  await section("3. Admin role separation — least-privilege matrix and null-role fallback", testRoleSeparation);
  await section("4a. Dual approval — initiator cannot approve own request", testDualApprovalSelfApprovalRejected);
  await section("4b. Dual approval — expired request cannot be claimed", testDualApprovalExpiredRejected);
  await section("4c. Dual approval — no double execution under a concurrent approval race", testDualApprovalNoDoubleExecutionUnderRace);
  await section("4d. Dual approval — same approver can resume after a failed execution; a different admin cannot take over", testDualApprovalResumeAfterFailedExecution);
  await section("4e. Dual approval — reject vs. cancel semantics", testDualApprovalRejectAndCancel);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.log("Failures:", failures);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
