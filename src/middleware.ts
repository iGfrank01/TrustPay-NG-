import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session-core";

export const config = {
  matcher: ["/dashboard/seller/:path*", "/dashboard/admin/:path*"],
};

/** Coarse check only (valid signed cookie present) — the authoritative
 *  SELLER/ADMIN-role + DB check happens in each page via getCurrentSeller()
 *  / getCurrentAdmin(). */
export async function middleware(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const payload = token ? await verifySession(token) : null;

  const isAdminRoute = request.nextUrl.pathname.startsWith("/dashboard/admin");

  if (!payload) {
    const loginPath = isAdminRoute ? "/admin/login" : "/login";
    return NextResponse.redirect(new URL(loginPath, request.url));
  }

  // A "mfa_pending" token means the password was correct but the second
  // factor hasn't been entered yet — it must never reach a protected
  // dashboard route, even though it's a validly-signed token. Send it back
  // to finish MFA instead (defense in depth; getCurrentAdmin/getCurrentSeller
  // reject it too, so this is a redirect for UX, not the only guard).
  if (payload.purpose === "mfa_pending") {
    const redirectPath = isAdminRoute ? "/admin/mfa/verify" : "/login";
    return NextResponse.redirect(new URL(redirectPath, request.url));
  }

  return NextResponse.next();
}
