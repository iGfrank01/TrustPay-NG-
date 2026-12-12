-- AlterTable
-- NOTE: existing rows were backfilled with scrypt hashes of one-time
-- temporary passwords out-of-band (not stored in this migration) before
-- this NOT NULL constraint was applied. A fresh database has no existing
-- rows, so the two steps below run back-to-back with nothing to backfill.
ALTER TABLE "users" ADD COLUMN "passwordHash" TEXT;
ALTER TABLE "users" ALTER COLUMN "passwordHash" SET NOT NULL;
