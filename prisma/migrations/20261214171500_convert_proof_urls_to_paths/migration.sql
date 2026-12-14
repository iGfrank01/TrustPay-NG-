-- The escrow-proofs bucket is becoming private (no more public getPublicUrl
-- reads). Every stored "URL" column so far actually holds a full public URL
-- (https://.../storage/v1/object/public/escrow-proofs/<path>); strip that
-- prefix down to the bare object path, which is what getSignedProofUrl now
-- expects. New uploads already store bare paths going forward.

UPDATE escrow_transactions
SET "dispatchProofUrl" = replace(
  "dispatchProofUrl",
  'https://aglfrzwutiterwxgquct.supabase.co/storage/v1/object/public/escrow-proofs/',
  ''
)
WHERE "dispatchProofUrl" IS NOT NULL;

UPDATE escrow_transactions
SET "buyerProofUrl" = replace(
  "buyerProofUrl",
  'https://aglfrzwutiterwxgquct.supabase.co/storage/v1/object/public/escrow-proofs/',
  ''
)
WHERE "buyerProofUrl" IS NOT NULL;

UPDATE users
SET "kycDocumentUrl" = replace(
  "kycDocumentUrl",
  'https://aglfrzwutiterwxgquct.supabase.co/storage/v1/object/public/escrow-proofs/',
  ''
)
WHERE "kycDocumentUrl" IS NOT NULL;

UPDATE dispute_messages
SET "evidenceUrl" = replace(
  "evidenceUrl",
  'https://aglfrzwutiterwxgquct.supabase.co/storage/v1/object/public/escrow-proofs/',
  ''
)
WHERE "evidenceUrl" IS NOT NULL;

UPDATE disputes
SET "evidenceUrls" = (
  SELECT array_agg(
    replace(url, 'https://aglfrzwutiterwxgquct.supabase.co/storage/v1/object/public/escrow-proofs/', '')
  )
  FROM unnest("evidenceUrls") AS url
)
WHERE array_length("evidenceUrls", 1) > 0;
