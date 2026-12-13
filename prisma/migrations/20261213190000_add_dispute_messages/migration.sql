CREATE TABLE IF NOT EXISTS "dispute_messages" (
  "id" TEXT NOT NULL,
  "disputeId" TEXT NOT NULL,
  "senderRole" TEXT NOT NULL,
  "senderName" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "evidenceUrl" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dispute_messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "dispute_messages_disputeId_idx" ON "dispute_messages"("disputeId");

ALTER TABLE "dispute_messages"
  ADD CONSTRAINT "dispute_messages_disputeId_fkey"
  FOREIGN KEY ("disputeId") REFERENCES "disputes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
