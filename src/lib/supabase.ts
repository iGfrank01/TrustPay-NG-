import "server-only";
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceRoleKey) {
  throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
}

/**
 * Server-side Supabase client for Storage, using the service_role key.
 * The "escrow-proofs" bucket is private with no storage policies — every
 * upload and every signed-URL read goes through this service-role client
 * (which bypasses storage RLS entirely), never the public anon key. Safe
 * only because this file is server-only and the key is never exposed to
 * the client; every call here is already gated by our own session/ownership
 * checks before it's ever reached.
 */
export const supabaseAdmin = createClient(url, serviceRoleKey, {
  auth: { persistSession: false },
});

export const ESCROW_PROOFS_BUCKET = "escrow-proofs";

/**
 * Turns a stored object path (e.g. "dispatch/TRX-123-NG-...jpg") into a
 * short-lived signed URL for display. Generated fresh on every render
 * rather than stored, since a leaked long-lived link would otherwise expose
 * the same sensitive files (buyer IDs, KYC documents) the private bucket is
 * meant to protect. Returns null for a null/empty path or a signing failure
 * (e.g. the object no longer exists) — callers already treat a null proof
 * URL as "no proof uploaded yet" everywhere in the UI.
 */
export async function getSignedProofUrl(
  path: string | null | undefined,
  expiresInSeconds = 300
): Promise<string | null> {
  if (!path) return null;
  const { data, error } = await supabaseAdmin.storage
    .from(ESCROW_PROOFS_BUCKET)
    .createSignedUrl(path, expiresInSeconds);
  if (error || !data) {
    console.error("[storage] failed to sign URL for", path, error);
    return null;
  }
  return data.signedUrl;
}

/** Batch variant so a page with many evidence/proof links signs them all in
 *  parallel instead of one sequential round-trip per link. */
export async function getSignedProofUrls(
  paths: (string | null | undefined)[],
  expiresInSeconds = 300
): Promise<(string | null)[]> {
  return Promise.all(paths.map((p) => getSignedProofUrl(p, expiresInSeconds)));
}
