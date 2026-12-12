import "server-only";
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  throw new Error("SUPABASE_URL and SUPABASE_ANON_KEY must be set");
}

/**
 * Server-side Supabase client for Storage only (no auth session persistence
 * needed here). Uses the anon key — fine for this use case because the only
 * thing it can do is write into the public "escrow-proofs" bucket per its
 * RLS policy, and every write is already gated by our own session checks
 * before this is ever called.
 */
export const supabase = createClient(url, anonKey, {
  auth: { persistSession: false },
});

export const ESCROW_PROOFS_BUCKET = "escrow-proofs";
