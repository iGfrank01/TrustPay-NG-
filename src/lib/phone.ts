// No "server-only" here: pure string logic, safe to import from client
// components too (e.g. the homepage Track My Order lookup form).

/**
 * Canonicalizes a Nigerian phone number to "+234XXXXXXXXXX" so every write
 * path (signup, checkout, lookups) stores and compares the same shape,
 * regardless of whether the user typed a local ("0801...") or
 * international ("+234801...") form.
 */
export function normalizeNigerianPhone(input: string): string {
  const trimmed = input.trim();
  if (trimmed.startsWith("+234")) return trimmed;
  if (trimmed.startsWith("234")) return `+${trimmed}`;
  if (trimmed.startsWith("0")) return `+234${trimmed.slice(1)}`;
  return trimmed;
}
