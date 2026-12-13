import "server-only";
import { supabase, ESCROW_PROOFS_BUCKET } from "@/lib/supabase";

const MAX_BYTES = 15 * 1024 * 1024; // 15MB
const ALLOWED_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/quicktime",
];

/**
 * Uploads a file into the public "escrow-proofs" Supabase Storage bucket
 * and returns its public URL. Storage (not local disk) is required because
 * Vercel's filesystem is read-only/ephemeral at runtime — files saved to
 * `public/uploads` would vanish between deploys and requests.
 */
async function saveFile(
  file: File,
  subdir: string,
  namePrefix: string
): Promise<string> {
  if (!ALLOWED_TYPES.includes(file.type)) {
    throw new Error(`Unsupported file type: ${file.type}`);
  }
  if (file.size > MAX_BYTES) {
    throw new Error("File too large (max 15MB)");
  }

  const ext = file.type.split("/")[1] === "quicktime" ? "mov" : file.type.split("/")[1];
  const filename = `${subdir}/${namePrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const buffer = Buffer.from(await file.arrayBuffer());

  const { error } = await supabase.storage
    .from(ESCROW_PROOFS_BUCKET)
    .upload(filename, buffer, { contentType: file.type, upsert: false });

  if (error) throw new Error(`Upload failed: ${error.message}`);

  const { data } = supabase.storage.from(ESCROW_PROOFS_BUCKET).getPublicUrl(filename);
  return data.publicUrl;
}

/** Flow C: seller's dispatch-proof photo/video. */
export function saveDispatchProof(file: File, reference: string): Promise<string> {
  return saveFile(file, "dispatch", reference);
}

/** Flow C (1-tap handshake): buyer's photo of the item they received. */
export function saveBuyerReceiptProof(file: File, reference: string): Promise<string> {
  return saveFile(file, "buyer-proof", reference);
}

/** Seller KYC Tier 2/3 submission: ID photo or CAC registration document. */
export function saveKycDocument(file: File, userId: string): Promise<string> {
  return saveFile(file, "kyc", userId);
}

/** Flow E: buyer's unboxing evidence when reporting a problem. Non-empty
 *  files are saved in parallel; any that fail validation are skipped rather
 *  than failing the whole submission. */
export async function saveDisputeEvidence(
  files: File[],
  reference: string
): Promise<string[]> {
  const nonEmpty = files.filter((f) => f.size > 0);
  const results = await Promise.allSettled(
    nonEmpty.map((f) => saveFile(f, "disputes", reference))
  );
  return results
    .filter((r): r is PromiseFulfilledResult<string> => r.status === "fulfilled")
    .map((r) => r.value);
}
