-- AlterTable
ALTER TABLE "platform_config" ADD COLUMN     "evidenceDuplicateHammingMax" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "evidenceMaxDarknessMean" INTEGER NOT NULL DEFAULT 20,
ADD COLUMN     "evidenceMinBlurVariance" INTEGER NOT NULL DEFAULT 60,
ADD COLUMN     "evidenceMinContrastStdDev" INTEGER NOT NULL DEFAULT 8,
ADD COLUMN     "evidenceMinHeightPx" INTEGER NOT NULL DEFAULT 400,
ADD COLUMN     "evidenceMinWidthPx" INTEGER NOT NULL DEFAULT 400,
ADD COLUMN     "evidenceStaleCaptureHours" INTEGER NOT NULL DEFAULT 48;

-- CreateTable
CREATE TABLE "uploaded_evidence" (
    "id" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "displayPath" TEXT,
    "category" TEXT NOT NULL,
    "transactionId" TEXT,
    "uploaderRole" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "perceptualHash" TEXT,
    "fileSizeBytes" INTEGER NOT NULL,
    "mimeType" TEXT NOT NULL,
    "exifCapturedAt" TIMESTAMP(3),
    "exifDeviceModel" TEXT,
    "exifHadGps" BOOLEAN NOT NULL DEFAULT false,
    "flags" TEXT[],
    "duplicateOfPath" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "uploaded_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "uploaded_evidence_path_key" ON "uploaded_evidence"("path");

-- CreateIndex
CREATE INDEX "uploaded_evidence_transactionId_idx" ON "uploaded_evidence"("transactionId");

-- CreateIndex
CREATE INDEX "uploaded_evidence_perceptualHash_idx" ON "uploaded_evidence"("perceptualHash");

-- New tables don't inherit RLS automatically (only grants are covered by the
-- earlier ALTER DEFAULT PRIVILEGES) — enable it explicitly, matching every
-- other public table.
ALTER TABLE public.uploaded_evidence ENABLE ROW LEVEL SECURITY;
