import "server-only";
import { headers } from "next/headers";

/**
 * A safe absolute origin for URLs handed to an external party (Paystack's
 * checkout callback, in particular): prefers NEXT_PUBLIC_APP_URL when it
 * looks like a genuine absolute http(s) URL, otherwise falls back to the
 * current request's own Host header, so a missing or stale/localhost env
 * var can never produce a callback URL Paystack rejects in production.
 */
export async function getAppOrigin(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const looksValid = configured && /^https?:\/\/.+/i.test(configured) && !/localhost|127\.0\.0\.1/i.test(configured);
  if (looksValid) {
    return configured!.replace(/\/+$/, "");
  }

  const h = await headers();
  const host = h.get("host");
  if (host) {
    const proto = h.get("x-forwarded-proto") ?? (/localhost|127\.0\.0\.1/i.test(host) ? "http" : "https");
    return `${proto}://${host}`;
  }

  return configured?.replace(/\/+$/, "") || "http://localhost:3000";
}
