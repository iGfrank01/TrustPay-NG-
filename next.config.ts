import type { NextConfig } from "next";
import path from "path";

// Checkout is a full-page redirect to Paystack's own hosted page
// (authorization_url), never an embedded script/iframe — so a strict CSP
// here doesn't need to whitelist js.paystack.co or checkout.paystack.com.
const SECURITY_HEADERS = [
  // No one should ever be able to frame /pay/[reference] or the dashboards
  // for a clickjacking/UI-redress attack.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.join(__dirname),
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
};

export default nextConfig;
