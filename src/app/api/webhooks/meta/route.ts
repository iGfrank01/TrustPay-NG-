import crypto from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { decryptSecret } from "@/lib/secretCodec";

// Fixed trigger-phrase list (not per-rule configurable) — matched
// case-insensitively against a comment's text.
const TRIGGER_PHRASES = ["i need", "interested", "link", "order", "price", "how much"];

/** Meta's one-time webhook subscription handshake. */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode === "subscribe" && challenge && token === process.env.META_WEBHOOK_VERIFY_TOKEN) {
    return new Response(challenge, { status: 200 });
  }
  return NextResponse.json({ error: "Verification failed" }, { status: 403 });
}

interface MetaChangeValue {
  comment_id?: string;
  text?: string;
}

interface MetaChange {
  field: string;
  value: MetaChangeValue;
}

interface MetaEntry {
  id: string;
  changes?: MetaChange[];
}

interface MetaWebhookPayload {
  object: string;
  entry?: MetaEntry[];
}

function verifySignature(rawBody: string, signature: string | null): boolean {
  const secret = process.env.META_APP_SECRET;
  // Fail CLOSED, not open: this endpoint, once a seller connects a Page,
  // triggers outbound Graph API calls using that seller's stored access
  // token on nothing more than a matching metaPageId + comment_id in the
  // request body — both guessable/attacker-chosen. A missing secret must
  // reject every request, not silently accept everything as if it were
  // genuinely from Meta.
  if (!secret) {
    console.error(
      "[meta webhook] META_APP_SECRET is not configured — rejecting all events rather than accepting them unverified."
    );
    return false;
  }
  if (!signature) return false;

  const expected = `sha256=${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`;
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Comment-triggered auto-reply + DM for Instagram/Facebook. A pragmatic MVP:
 * the seller pastes their own Page Access Token (see /dashboard/seller/account)
 * rather than a full OAuth connect flow, which would require Meta's own App
 * Review process. Always acknowledges quickly — a bad comment or a missing
 * seller connection is logged, never thrown, so Meta doesn't retry forever.
 */
export async function POST(req: Request) {
  const rawBody = await req.text();
  const signature = req.headers.get("x-hub-signature-256");

  if (!verifySignature(rawBody, signature)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  try {
    const payload = JSON.parse(rawBody) as MetaWebhookPayload;
    await Promise.all((payload.entry ?? []).map(processEntry));
  } catch (err) {
    console.error("[meta webhook] processing failed", err);
  }

  return NextResponse.json({ received: true });
}

async function processEntry(entry: MetaEntry) {
  const seller = await prisma.user.findUnique({ where: { metaPageId: entry.id } });
  const accessToken =
    decryptSecret(seller?.metaPageAccessTokenEncrypted) ?? seller?.metaPageAccessToken ?? null;
  if (!accessToken) return;

  for (const change of entry.changes ?? []) {
    if (change.field !== "feed" && change.field !== "comments") continue;

    const text = change.value.text?.toLowerCase();
    const commentId = change.value.comment_id;
    if (!text || !commentId) continue;
    if (!TRIGGER_PHRASES.some((phrase) => text.includes(phrase))) continue;

    const rule = await prisma.autoReplyRule.findFirst({
      where: { sellerId: seller!.id, isActive: true },
      orderBy: { createdAt: "asc" },
    });
    if (!rule) continue;

    await Promise.all([
      replyToComment(commentId, rule.replyText, accessToken),
      sendPrivateReply(commentId, rule.dmText, accessToken),
    ]);
  }
}

async function replyToComment(commentId: string, message: string, accessToken: string) {
  try {
    await fetch(`https://graph.facebook.com/v19.0/${commentId}/replies`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, access_token: accessToken }),
    });
  } catch (err) {
    console.error("[meta webhook] public reply failed", err);
  }
}

async function sendPrivateReply(commentId: string, message: string, accessToken: string) {
  try {
    await fetch(`https://graph.facebook.com/v19.0/${commentId}/private_replies`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, access_token: accessToken }),
    });
  } catch (err) {
    console.error("[meta webhook] private reply failed", err);
  }
}
