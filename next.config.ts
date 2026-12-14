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
  experimental: {
    serverActions: {
      // Next.js caps a Server Action's request body at 1MB by default — a
      // live camera photo (dispatch proof, buyer receipt, dispute evidence,
      // KYC docs all go through this) routinely exceeds that, so uploads
      // were being silently rejected by the framework before our own
      // 15MB-aware validation in src/lib/upload.ts ever ran. A little
      // headroom above that 15MB ceiling covers multipart overhead.
      bodySizeLimit: "20mb",
    },
  },
};

export default nextConfig;
