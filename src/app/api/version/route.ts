import { NextResponse } from "next/server";

// Diagnostic-only: reports which commit Vercel actually built, so a
// stale-looking production behavior can be told apart from a real code bug.
export function GET() {
  return NextResponse.json({
    sha: process.env.VERCEL_GIT_COMMIT_SHA ?? null,
    ref: process.env.VERCEL_GIT_COMMIT_REF ?? null,
    builtAt: process.env.VERCEL_BUILD_TIME ?? null,
  });
}
