/**
 * Real notification delivery for every Flow B/C/D milestone (buyer OTP,
 * seller funded/released alerts, buyer dispatch alert) plus password resets:
 * email via Resend, SMS/WhatsApp via Termii. Every send is best-effort and
 * non-blocking — a missing API key (local/test) or a provider outage is
 * logged, never thrown, so a notification failure can never break a payment,
 * dispatch, or release.
 */

// Must be an address on a domain verified with Resend — resend.dev's shared
// onboarding@resend.dev sender silently rejects mail to anyone but the
// account owner, which is how a "successful" send can still never arrive.
const EMAIL_FROM_ADDRESS =
  process.env.RESEND_FROM_EMAIL ||
  process.env.EMAIL_FROM ||
  "TrustPay NG <trustpay@ifdaily.net>";

/** Every console.log fallback below exists so local/test flows are still
 *  testable without real Resend/Termii keys — never to leave a real secret
 *  (an OTP, a password-reset link, a buyer's private token-bearing URL)
 *  sitting in plaintext in Vercel's runtime logs, which the whole rest of
 *  this app goes out of its way to avoid storing in the database. Log that
 *  delivery fell back, never the secret itself, once this is production. */
function logSecretFallback(label: string, secret: string): void {
  if (process.env.NODE_ENV === "production") {
    console.log(`[notify] ${label}: delivery failed, no provider configured or reachable`);
    return;
  }
  console.log(`[notify] ${label}: ${secret}`);
}

interface SendResult {
  ok: boolean;
  /** Only set when a configured provider actually attempted the send and
   *  failed — never set just because no API key is configured, so callers
   *  can tell a real delivery failure apart from the normal local/test case. */
  error?: string;
}

async function sendEmail(params: {
  to: string;
  subject: string;
  html: string;
  platformName: string;
}): Promise<SendResult> {
  const resendKey = process.env.RESEND_API_KEY;
  if (!resendKey) return { ok: false };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: EMAIL_FROM_ADDRESS,
        to: params.to,
        subject: params.subject,
        html: params.html,
      }),
    });
    if (res.ok) return { ok: true };
    const body = await res.text();
    console.error("[notify] Resend send failed", res.status, body);
    return {
      ok: false,
      error: `We couldn't send your email right now (error ${res.status}). Please try again shortly or contact support.`,
    };
  } catch (err) {
    console.error("[notify] Resend send errored", err);
    return {
      ok: false,
      error: "We couldn't send your email right now. Please try again shortly or contact support.",
    };
  }
}

async function sendSms(params: {
  to: string;
  text: string;
  platformName: string;
}): Promise<SendResult> {
  const termiiKey = process.env.TERMII_API_KEY;
  if (!termiiKey) return { ok: false };
  try {
    const res = await fetch("https://api.ng.termii.com/api/sms/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: termiiKey,
        to: params.to,
        from: process.env.TERMII_SENDER_ID || params.platformName,
        sms: params.text,
        type: "plain",
        channel: "generic",
      }),
    });
    if (res.ok) return { ok: true };
    const body = await res.text();
    console.error("[notify] Termii send failed", res.status, body);
    return {
      ok: false,
      error: `We couldn't send your SMS code right now (error ${res.status}). Please try again shortly or contact support.`,
    };
  } catch (err) {
    console.error("[notify] Termii send errored", err);
    return {
      ok: false,
      error: "We couldn't send your SMS code right now. Please try again shortly or contact support.",
    };
  }
}

interface OrderNotifyBase {
  reference: string;
  itemTitle: string;
  platformName: string;
  trackingUrl: string;
}

/** Flow B: buyer's payment confirmed — send their delivery OTP by SMS/WhatsApp (never by email: buyers have no email on file). */
export async function sendDeliveryOtpToBuyer(
  params: OrderNotifyBase & { buyerPhone: string; otp: string; amountFormatted: string }
): Promise<void> {
  const text = `${params.platformName}: Payment of ${params.amountFormatted} confirmed for "${params.itemTitle}" (${params.reference}). Give the rider this code ONLY when your item arrives: ${params.otp}. Track: ${params.trackingUrl}`;
  const sent = await sendSms({ to: params.buyerPhone, text, platformName: params.platformName });
  if (!sent.ok) {
    logSecretFallback(`delivery OTP for ${params.reference} -> ${params.buyerPhone}`, params.otp);
  }
}

/** Flow B: tell the seller a sale has been funded and it's time to ship — email first, SMS fallback. */
export async function alertSellerOrderFunded(
  params: OrderNotifyBase & {
    sellerEmail: string;
    sellerPhone: string;
    amountFormatted: string;
  }
): Promise<void> {
  const subject = `Order Funded! Ship "${params.itemTitle}" now — ${params.reference}`;
  const html = `<p>Good news — <strong>${params.amountFormatted}</strong> has been paid into escrow for <strong>${params.itemTitle}</strong> (${params.reference}).</p><p>Ship the item now and mark it dispatched here: <a href="${params.trackingUrl}">${params.trackingUrl}</a></p>`;
  if ((await sendEmail({ to: params.sellerEmail, subject, html, platformName: params.platformName })).ok) return;

  const text = `${params.platformName}: Order Funded! ${params.amountFormatted} paid for "${params.itemTitle}" (${params.reference}). Ship now: ${params.trackingUrl}`;
  const sent = await sendSms({ to: params.sellerPhone, text, platformName: params.platformName });
  if (!sent.ok) {
    console.log(`[notify] order funded, notify seller ${params.sellerPhone}: ${params.reference}`);
  }
}

/** Flow C: tell the buyer their item is on its way and to have their OTP ready (the code itself is never repeated here or shown to the seller). */
export async function alertBuyerOrderDispatched(
  params: OrderNotifyBase & { buyerPhone: string }
): Promise<void> {
  const text = `${params.platformName}: "${params.itemTitle}" (${params.reference}) has been dispatched! Have your 4-digit code ready to give the rider on arrival. Track: ${params.trackingUrl}`;
  const sent = await sendSms({ to: params.buyerPhone, text, platformName: params.platformName });
  if (!sent.ok) {
    console.log(`[notify] order dispatched for ${params.reference} -> ${params.buyerPhone}`);
  }
}

/** Flow C (1-tap handshake): tell the seller the buyer has self-confirmed receipt and funds are ready to claim instantly — email first, SMS fallback. */
export async function alertSellerBuyerAuthorized(
  params: OrderNotifyBase & {
    sellerEmail: string;
    sellerPhone: string;
  }
): Promise<void> {
  const subject = `Buyer confirmed receipt — claim your funds now: "${params.itemTitle}"`;
  const html = `<p>The buyer has confirmed they received <strong>${params.itemTitle}</strong> (${params.reference}) and authorized release.</p><p>Claim your funds now — no OTP needed: <a href="${params.trackingUrl}">${params.trackingUrl}</a></p>`;
  if ((await sendEmail({ to: params.sellerEmail, subject, html, platformName: params.platformName })).ok) return;

  const text = `${params.platformName}: Buyer confirmed receipt of "${params.itemTitle}" (${params.reference}) — claim your funds now: ${params.trackingUrl}`;
  const sent = await sendSms({ to: params.sellerPhone, text, platformName: params.platformName });
  if (!sent.ok) {
    console.log(`[notify] buyer authorized receipt, notify seller ${params.sellerPhone}: ${params.reference}`);
  }
}

/** Flow D: tell the seller funds have landed in their wallet — email first, SMS fallback. */
export async function alertSellerFundsReleased(
  params: OrderNotifyBase & {
    sellerEmail: string;
    sellerPhone: string;
    payoutFormatted: string;
  }
): Promise<void> {
  const subject = `Funds Released: ${params.payoutFormatted} for "${params.itemTitle}"`;
  const html = `<p><strong>${params.payoutFormatted}</strong> has been credited to your ${params.platformName} wallet for <strong>${params.itemTitle}</strong> (${params.reference}).</p><p>View your wallet: <a href="${params.trackingUrl}">${params.trackingUrl}</a></p>`;
  if ((await sendEmail({ to: params.sellerEmail, subject, html, platformName: params.platformName })).ok) return;

  const text = `${params.platformName}: ${params.payoutFormatted} released to your wallet for "${params.itemTitle}" (${params.reference}).`;
  const sent = await sendSms({ to: params.sellerPhone, text, platformName: params.platformName });
  if (!sent.ok) {
    console.log(`[notify] funds released, notify seller ${params.sellerPhone}: ${params.reference}`);
  }
}

/** Flow D: tell the buyer their payment has been released to the seller — SMS/WhatsApp only (buyers have no email on file). */
export async function alertBuyerFundsReleased(
  params: OrderNotifyBase & { buyerPhone: string; amountFormatted: string }
): Promise<void> {
  const text = `${params.platformName}: Delivery confirmed. ${params.amountFormatted} has been released to the seller for "${params.itemTitle}" (${params.reference}). Your official receipt: ${params.trackingUrl}`;
  const sent = await sendSms({ to: params.buyerPhone, text, platformName: params.platformName });
  if (!sent.ok) {
    console.log(`[notify] funds released, notify buyer ${params.buyerPhone}: ${params.reference}`);
  }
}

/** Flow E: a dispute was just opened — tell the seller (email first, SMS fallback) and alert the admin inbox. */
export async function alertSellerDisputeOpened(
  params: OrderNotifyBase & {
    sellerEmail: string;
    sellerPhone: string;
    reasonLabel: string;
  }
): Promise<void> {
  const subject = `Dispute opened: "${params.itemTitle}" (${params.reference})`;
  const html = `<p>The buyer has opened a dispute on <strong>${params.itemTitle}</strong> (${params.reference}): <strong>${params.reasonLabel}</strong>.</p><p>Funds are frozen. Review the evidence and respond in the dispute room: <a href="${params.trackingUrl}">${params.trackingUrl}</a></p>`;
  if ((await sendEmail({ to: params.sellerEmail, subject, html, platformName: params.platformName })).ok) return;

  const text = `${params.platformName}: Dispute opened on "${params.itemTitle}" (${params.reference}) — ${params.reasonLabel}. Respond here: ${params.trackingUrl}`;
  const sent = await sendSms({ to: params.sellerPhone, text, platformName: params.platformName });
  if (!sent.ok) {
    console.log(`[notify] dispute opened, notify seller ${params.sellerPhone}: ${params.reference}`);
  }
}

/** Flow E: notify the platform admin inbox (support email) that a dispute needs review. */
export async function alertAdminDisputeOpened(
  params: OrderNotifyBase & { supportEmail: string; reasonLabel: string }
): Promise<void> {
  const subject = `[Admin] New dispute: "${params.itemTitle}" (${params.reference})`;
  const html = `<p>A buyer opened a dispute — <strong>${params.reasonLabel}</strong> — on <strong>${params.itemTitle}</strong> (${params.reference}).</p><p>Review it in the admin dashboard: <a href="${params.trackingUrl}">${params.trackingUrl}</a></p>`;
  const sent = await sendEmail({ to: params.supportEmail, subject, html, platformName: params.platformName });
  if (!sent.ok) {
    console.log(`[notify] dispute opened, notify admin ${params.supportEmail}: ${params.reference}`);
  }
}

/** Homepage "Track Your Order" phone lookup, when it matches more than one
 *  order: never list order titles/amounts/status back to whoever typed the
 *  phone number (it isn't a secret — anyone could type someone else's), text
 *  the private per-order links to that phone instead. */
export async function sendOrderTrackingLinksSms(params: {
  phone: string;
  links: string[];
  platformName: string;
}): Promise<void> {
  const text = `${params.platformName}: your orders — ${params.links.join(" | ")}`;
  const sent = await sendSms({ to: params.phone, text, platformName: params.platformName });
  if (!sent.ok) {
    logSecretFallback(`order tracking links for ${params.phone}`, params.links.join(", "));
  }
}

/** Second factor before a bank withdrawal is processed — email first, SMS fallback. */
export async function sendWithdrawalOtp(params: {
  email: string;
  phone: string;
  otp: string;
  platformName: string;
  expiryMinutes: number;
}): Promise<{ delivered: boolean; channel: "email" | "sms" | "none"; error?: string }> {
  const html = `<p>Your ${params.platformName} withdrawal code is:</p><p style="font-size:28px;font-weight:700;letter-spacing:4px;">${params.otp}</p><p>This code expires in ${params.expiryMinutes} minutes. Never share it with anyone — not even someone claiming to be from ${params.platformName}.</p>`;
  const emailResult = await sendEmail({
    to: params.email,
    subject: `${params.platformName} withdrawal code: ${params.otp}`,
    html,
    platformName: params.platformName,
  });
  if (emailResult.ok) return { delivered: true, channel: "email" };

  const text = `${params.platformName}: your withdrawal code is ${params.otp}. Expires in ${params.expiryMinutes} minutes. Never share this code.`;
  const smsResult = await sendSms({ to: params.phone, text, platformName: params.platformName });
  if (smsResult.ok) return { delivered: true, channel: "sms" };

  logSecretFallback(`withdrawal OTP for ${params.email}`, params.otp);
  return { delivered: false, channel: "none", error: emailResult.error || smsResult.error };
}

/** Mandatory sign-up verification — email first, SMS fallback. */
export async function sendSignupOtp(params: {
  email: string;
  phone: string;
  otp: string;
  platformName: string;
  expiryMinutes: number;
}): Promise<{ delivered: boolean; channel: "email" | "sms" | "none"; error?: string }> {
  const html = `<p>Welcome to ${params.platformName}! Your verification code is:</p><p style="font-size:28px;font-weight:700;letter-spacing:4px;">${params.otp}</p><p>This code expires in ${params.expiryMinutes} minutes.</p>`;
  const emailResult = await sendEmail({
    to: params.email,
    subject: `${params.platformName} verification code: ${params.otp}`,
    html,
    platformName: params.platformName,
  });
  if (emailResult.ok) return { delivered: true, channel: "email" };

  const text = `${params.platformName}: your verification code is ${params.otp}. Expires in ${params.expiryMinutes} minutes.`;
  const smsResult = await sendSms({ to: params.phone, text, platformName: params.platformName });
  if (smsResult.ok) return { delivered: true, channel: "sms" };

  logSecretFallback(`signup OTP for ${params.email}`, params.otp);
  return { delivered: false, channel: "none", error: emailResult.error || smsResult.error };
}

/**
 * Sends a password-reset link by email (Resend) if RESEND_API_KEY is set,
 * else by SMS (Termii) if TERMII_API_KEY is set. Neither key configured
 * (e.g. local/test) is not an error — the caller falls back to showing the
 * link directly in the UI so resets are still testable end-to-end.
 */
export async function sendPasswordResetLink(params: {
  email: string;
  phone: string;
  resetUrl: string;
  platformName: string;
}): Promise<{ delivered: boolean; channel: "email" | "sms" | "none"; error?: string }> {
  const html = `<p>Tap the link below to set a new password. It expires in 1 hour.</p><p><a href="${params.resetUrl}">${params.resetUrl}</a></p><p>If you didn't request this, you can ignore this email.</p>`;
  const emailResult = await sendEmail({
    to: params.email,
    subject: `Reset your ${params.platformName} password`,
    html,
    platformName: params.platformName,
  });
  if (emailResult.ok) return { delivered: true, channel: "email" };

  const text = `${params.platformName}: reset your password (expires in 1h): ${params.resetUrl}`;
  const smsResult = await sendSms({ to: params.phone, text, platformName: params.platformName });
  if (smsResult.ok) return { delivered: true, channel: "sms" };

  logSecretFallback(`password reset link for ${params.email}`, params.resetUrl);
  return { delivered: false, channel: "none", error: emailResult.error || smsResult.error };
}
