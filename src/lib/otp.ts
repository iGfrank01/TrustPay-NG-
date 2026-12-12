import crypto from "crypto";

/** Generates a random 4-digit delivery OTP (e.g. "0482"), kept server-side and
 *  shown only to the buyer — never sent to the seller's client (Security Rule #4). */
export function generateDeliveryOtp(): string {
  return crypto.randomInt(0, 10000).toString().padStart(4, "0");
}
