/**
 * Starts (or stops) a genuinely local, isolated Postgres instance for
 * running scripts/security-audit-tests.js — no Docker, no network, no
 * Supabase. Binaries come from the `embedded-postgres` devDependency,
 * downloaded once at `npm install` time; the data directory lives under
 * .local-test-db/ (gitignored) and is wiped clean on every `start`, so
 * each test run gets a fresh database.
 *
 * Usage:
 *   node scripts/local-test-db.js start   # prints TEST_DATABASE_URL, blocks until Ctrl+C
 *   node scripts/local-test-db.js url     # just prints the connection string (for scripting)
 */
const path = require("path");
const EmbeddedPostgres = require("embedded-postgres").default;

const DATA_DIR = path.join(__dirname, "..", ".local-test-db");
const PORT = 54329; // unlikely to collide with a real local Postgres on the default 5432
const USER = "trustpay_test";
const PASSWORD = "trustpay_test_local_only";
const DB_NAME = "trustpay_test";

const CONNECTION_URL = `postgresql://${USER}:${PASSWORD}@127.0.0.1:${PORT}/${DB_NAME}`;

function buildInstance() {
  return new EmbeddedPostgres({
    databaseDir: DATA_DIR,
    user: USER,
    password: PASSWORD,
    port: PORT,
    persistent: false, // wipe and reinitialize on every start — tests must begin from a known-empty schema
    // Force UTF8 regardless of the host OS's default locale/codepage (on
    // Windows, initdb otherwise silently picks WIN1252, which can't encode
    // the ₦ naira sign PlatformConfig's schema default uses, and prisma db
    // push fails with an opaque encoding error).
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
  });
}

async function start() {
  const pg = buildInstance();
  console.log(`[local-test-db] Initializing a fresh local Postgres at ${DATA_DIR} ...`);
  await pg.initialise();
  console.log("[local-test-db] Starting...");
  await pg.start();
  await pg.createDatabase(DB_NAME);
  console.log(`[local-test-db] Ready.\nTEST_DATABASE_URL="${CONNECTION_URL}"`);
  console.log("[local-test-db] Press Ctrl+C to stop.");

  const shutdown = async () => {
    console.log("\n[local-test-db] Stopping...");
    await pg.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

const cmd = process.argv[2];
if (cmd === "url") {
  console.log(CONNECTION_URL);
} else if (cmd === "start") {
  start().catch((err) => {
    console.error("[local-test-db] Failed to start:", err);
    process.exit(1);
  });
} else {
  console.error("Usage: node scripts/local-test-db.js start|url");
  process.exit(1);
}
