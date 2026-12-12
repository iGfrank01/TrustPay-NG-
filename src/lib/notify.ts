/**
 * Notification stubs for Flow B (buyer OTP, seller alert). Logs for now;
 * swap the bodies for real Termii (SMS/WhatsApp) and Resend (email) calls
 * once API keys are provisioned — call sites elsewhere don't need to change.
 */

export async function sendDeliveryOtpToBuyer(
  buyerPhone: string,
  otp: string,
  reference: string
): Promise<void> {
  console.log(
    `[notify] delivery OTP for ${reference} -> ${buyerPhone}: ${otp}`
  );
}

export async function alertSellerOrderFunded(
  sellerId: string,
  reference: string
): Promise<void> {
  console.log(`[notify] order funded, notify seller ${sellerId}: ${reference}`);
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
}): Promise<{ delivered: boolean; channel: "email" | "sms" | "none" }> {
  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: `${params.platformName} <onboarding@resend.dev>`,
          to: params.email,
          subject: `Reset your ${params.platformName} password`,
          html: `<p>Tap the link below to set a new password. It expires in 1 hour.</p><p><a href="${params.resetUrl}">${params.resetUrl}</a></p><p>If you didn't request this, you can ignore this email.</p>`,
        }),
      });
      if (res.ok) return { delivered: true, channel: "email" };
      console.error("[notify] Resend send failed", res.status, await res.text());
    } catch (err) {
      console.error("[notify] Resend send errored", err);
    }
  }

  const termiiKey = process.env.TERMII_API_KEY;
  if (termiiKey) {
    try {
      const res = await fetch("https://api.ng.termii.com/api/sms/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: termiiKey,
          to: params.phone,
          from: process.env.TERMII_SENDER_ID || params.platformName,
          sms: `${params.platformName}: reset your password (expires in 1h): ${params.resetUrl}`,
          type: "plain",
          channel: "generic",
        }),
      });
      if (res.ok) return { delivered: true, channel: "sms" };
      console.error("[notify] Termii send failed", res.status, await res.text());
    } catch (err) {
      console.error("[notify] Termii send errored", err);
    }
  }

  console.log(`[notify] password reset link for ${params.email}: ${params.resetUrl}`);
  return { delivered: false, channel: "none" };
}
