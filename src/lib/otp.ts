import crypto from "crypto";

/** Generates a random 4-digit delivery OTP (e.g. "0482"), kept server-side and
 *  shown only to the buyer — never sent to the seller's client (Security Rule #4). */
export function generateDeliveryOtp(): string {
  return crypto.randomInt(0, 10000).toString().padStart(4, "0");
}

/** Generates a random 6-digit withdrawal OTP, hashed before storage and sent
 *  to the seller's own email/phone — a second factor on top of session auth
 *  before any bank payout is processed. */
export function generateWithdrawalOtp(): string {
  return crypto.randomInt(0, 1000000).toString().padStart(6, "0");
}
