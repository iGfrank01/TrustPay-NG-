import "server-only";
import crypto from "crypto";

/** "TRX-89234-NG" style reference, per Flow A. */
export function generateReference(): string {
  const digits = crypto.randomInt(10000, 100000); // 5 digits
  return `TRX-${digits}-NG`;
}
