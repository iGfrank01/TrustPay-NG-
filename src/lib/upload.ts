import "server-only";
import crypto from "node:crypto";
import { supabaseAdmin, ESCROW_PROOFS_BUCKET } from "@/lib/supabase";
import { prisma } from "@/lib/prisma";
import { getPlatformConfig } from "@/lib/config";
import { analyzePhoto, isImageType, hammingDistance } from "@/lib/photoEvidence";

const MAX_BYTES = 15 * 1024 * 1024; // 15MB
const ALLOWED_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/quicktime",
];

type EvidenceCategory = "dispatch" | "buyer-proof" | "kyc" | "disputes";
type UploaderRole = "SELLER" | "BUYER" | "ADMIN";

/**
 * Uploads a file into the private "escrow-proofs" Supabase Storage bucket
 * and returns the object path safe to display (never a public URL — the
 * bucket has no public read access; callers resolve a path to a short-lived
 * signed URL with getSignedProofUrl only at the moment it's actually shown).
 *
 * For images outside the "kyc" category (dispatch/buyer-proof/dispute
 * evidence — the photos a dispute actually turns on), this also:
 *  - rejects unusable or suspect photos (too small/dark/blurry/near-blank,
 *    a likely screenshot, or a perceptual-hash match against a photo
 *    already used on a different order) with a clear, user-facing reason;
 *  - records a forensic UploadedEvidence row (hash, EXIF capture time/
 *    device, flags) for the admin dispute view;
 *  - stores the untouched original privately and a GPS/EXIF-stripped copy
 *    as the one ever actually shown to the counterparty or admin.
 * KYC identity documents skip all of this — these checks exist to keep
 * dispute evidence trustworthy, not to police ID-photo quality.
 */
async function saveFile(
  file: File,
  subdir: string,
  namePrefix: string,
  context: { category: EvidenceCategory; transactionId: string | null; uploaderRole: UploaderRole }
): Promise<string> {
  if (!ALLOWED_TYPES.includes(file.type)) {
    throw new Error(`Unsupported file type: ${file.type}`);
  }
  if (file.size > MAX_BYTES) {
    throw new Error("File too large (max 15MB)");
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const ext = file.type.split("/")[1] === "quicktime" ? "mov" : file.type.split("/")[1];
  const basePath = `${subdir}/${namePrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");

  // Exact-content dedup applies to every evidence type, including video —
  // we have no frame-extraction dependency (FFmpeg) available to do a real
  // perceptual/visual check on video the way analyzePhoto does for images,
  // so this is the practical, zero-dependency floor: the same file, byte
  // for byte, can never be reused as "proof" on two different orders. It
  // catches an identical re-upload; it does NOT catch a re-encoded or
  // trimmed copy of the same footage — that would need real video analysis,
  // which is explicitly not claimed here.
  if (context.category !== "kyc") {
    const exactDuplicate = await prisma.uploadedEvidence.findFirst({
      where: { sha256, transactionId: { not: context.transactionId } },
      select: { id: true },
    });
    if (exactDuplicate) {
      throw new Error(
        "This file appears to have already been used for a different order. Please upload a new, original file."
      );
    }
  }

  let analysis: Awaited<ReturnType<typeof analyzePhoto>> | null = null;
  if (context.category !== "kyc" && isImageType(file.type)) {
    const config = await getPlatformConfig();
    analysis = await analyzePhoto(buffer, file.type, {
      minWidthPx: config.evidenceMinWidthPx,
      minHeightPx: config.evidenceMinHeightPx,
      maxDarknessMean: config.evidenceMaxDarknessMean,
      minContrastStdDev: config.evidenceMinContrastStdDev,
      minBlurVariance: config.evidenceMinBlurVariance,
      staleCaptureHours: config.evidenceStaleCaptureHours,
    });
    if (analysis.rejectionReason) {
      throw new Error(analysis.rejectionReason);
    }
    if (analysis.perceptualHash) {
      const candidates = await prisma.uploadedEvidence.findMany({
        where: { perceptualHash: { not: null } },
        select: { perceptualHash: true },
      });
      const isDuplicate = candidates.some(
        (c) =>
          c.perceptualHash &&
          hammingDistance(c.perceptualHash, analysis!.perceptualHash!) <= config.evidenceDuplicateHammingMax
      );
      if (isDuplicate) {
        throw new Error(
          "This photo appears to have already been used for a different order. Please take a new, original photo of this item."
        );
      }
    }
  }

  const displayBuffer = analysis?.displayBuffer ?? buffer;
  const displayFilename = `${basePath}.${ext}`;
  const isSameBuffer = displayBuffer === buffer;
  const originalFilename = isSameBuffer ? displayFilename : `${basePath}-original.${ext}`;

  if (!isSameBuffer) {
    const { error: originalError } = await supabaseAdmin.storage
      .from(ESCROW_PROOFS_BUCKET)
      .upload(originalFilename, buffer, { contentType: file.type, upsert: false });
    if (originalError) throw new Error(`Upload failed: ${originalError.message}`);
  }

  const { error } = await supabaseAdmin.storage
    .from(ESCROW_PROOFS_BUCKET)
    .upload(displayFilename, displayBuffer, { contentType: file.type, upsert: false });
  if (error) throw new Error(`Upload failed: ${error.message}`);

  await prisma.uploadedEvidence.create({
    data: {
      path: originalFilename,
      displayPath: displayFilename,
      category: context.category,
      transactionId: context.transactionId,
      uploaderRole: context.uploaderRole,
      sha256,
      perceptualHash: analysis?.perceptualHash ?? null,
      fileSizeBytes: buffer.length,
      mimeType: file.type,
      exifCapturedAt: analysis?.exifCapturedAt ?? null,
      exifDeviceModel: analysis?.exifDeviceModel ?? null,
      exifHadGps: analysis?.exifHadGps ?? false,
      flags: analysis?.flags ?? [],
    },
  });

  return displayFilename;
}

/** Flow C: seller's dispatch-proof photo/video (single file). */
export function saveDispatchProof(
  file: File,
  reference: string,
  transactionId: string
): Promise<string> {
  return saveFile(file, "dispatch", reference, {
    category: "dispatch",
    transactionId,
    uploaderRole: "SELLER",
  });
}

/** Flow C: up to a handful of dispatch-proof photos. Sequential, not
 *  parallel, so a near-duplicate submitted in the same batch is still
 *  caught against the one just before it (same reasoning as
 *  saveDisputeEvidence below). A rejected photo throws immediately —
 *  the caller shows the reason and nothing partial is saved. */
export async function saveDispatchProofs(
  files: File[],
  reference: string,
  transactionId: string
): Promise<string[]> {
  const nonEmpty = files.filter((f) => f.size > 0);
  const results: string[] = [];
  for (const file of nonEmpty) {
    results.push(await saveDispatchProof(file, reference, transactionId));
  }
  return results;
}

/** Flow C (1-tap handshake): buyer's photo of the item they received. */
export function saveBuyerReceiptProof(
  file: File,
  reference: string,
  transactionId: string
): Promise<string> {
  return saveFile(file, "buyer-proof", reference, {
    category: "buyer-proof",
    transactionId,
    uploaderRole: "BUYER",
  });
}

/** Seller KYC Tier 2/3 submission: ID photo or CAC registration document. */
export function saveKycDocument(file: File, userId: string): Promise<string> {
  return saveFile(file, "kyc", userId, {
    category: "kyc",
    transactionId: null,
    uploaderRole: "SELLER",
  });
}

/**
 * Flow E: dispute evidence (the initial report, or a later counter-evidence
 * message). Processes sequentially, not in parallel, so a near-duplicate
 * submitted twice in the same batch is still caught against the first.
 * A rejected photo now throws — the caller shows the reason and lets the
 * uploader retake it, rather than the old silent "just drop that one" skip.
 */
export async function saveDisputeEvidence(
  files: File[],
  reference: string,
  transactionId: string,
  uploaderRole: UploaderRole
): Promise<string[]> {
  const nonEmpty = files.filter((f) => f.size > 0);
  const results: string[] = [];
  for (const file of nonEmpty) {
    results.push(
      await saveFile(file, "disputes", reference, {
        category: "disputes",
        transactionId,
        uploaderRole,
      })
    );
  }
  return results;
}
