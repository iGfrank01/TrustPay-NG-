// Shared by the buyer checkout form (client preview) and its server action
// (authoritative check) — never trust a client-only comparison, since the
// whole point is making sure a refund can only reach the buyer themselves.

/** Lowercase, alphabetic-only tokens, sorted so word order never matters. */
function normalizeNameTokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .sort();
}

/**
 * True when every token of the shorter name appears in the longer name —
 * tolerates a missing middle name ("Frank Idaresit" vs "FRANK IDARESIT
 * GODWIN") and word-order differences, while still blocking an unrelated
 * stranger's name.
 */
export function namesMatch(nameA: string, nameB: string): boolean {
  const a = normalizeNameTokens(nameA);
  const b = normalizeNameTokens(nameB);
  if (a.length === 0 || b.length === 0) return false;

  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  const longerSet = new Set(longer);
  return shorter.every((token) => longerSet.has(token));
}
