import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { secretMatches } from "@/lib/secretCodec";
import { buyerTokenCookieName, buyerTokenCookieOptions } from "@/lib/buyerAuth";

/**
 * Exchanges a buyer's private link token (`?t=...`) for the httpOnly cookie
 * that actually gates buyer actions/PII on /pay/[reference]. A Server
 * Component can't call cookies().set() itself, so /pay/[reference] redirects
 * here first whenever it sees ?t=, and this redirects straight back once the
 * cookie is set — same mechanism whether the link was opened on the original
 * device or a fresh one (from SMS/email).
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ reference: string }> }
) {
  const { reference } = await params;
  const token = req.nextUrl.searchParams.get("t");
  const dest = new URL(`/pay/${reference}`, req.url);
  const response = NextResponse.redirect(dest);

  if (token) {
    const transaction = await prisma.escrowTransaction.findUnique({
      where: { reference },
      select: { buyerTokenHash: true, buyerTokenExpiresAt: true },
    });
    const notExpired = !transaction?.buyerTokenExpiresAt || transaction.buyerTokenExpiresAt > new Date();
    if (transaction && notExpired && secretMatches(token, transaction.buyerTokenHash)) {
      response.cookies.set(buyerTokenCookieName(reference), token, buyerTokenCookieOptions());
    }
  }

  return response;
}
