update storage.buckets set public = false where id = 'escrow-proofs';
drop policy if exists "Public read escrow-proofs" on storage.objects;
drop policy if exists "Server insert escrow-proofs" on storage.objects;
