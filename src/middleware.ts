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

  if (!payload) {
    const isAdminRoute = request.nextUrl.pathname.startsWith("/dashboard/admin");
    const loginPath = isAdminRoute ? "/admin/login" : "/login";
    return NextResponse.redirect(new URL(loginPath, request.url));
  }

  return NextResponse.next();
}
