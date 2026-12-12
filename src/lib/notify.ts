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
