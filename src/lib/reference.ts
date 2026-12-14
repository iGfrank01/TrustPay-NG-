import "server-only";
import crypto from "crypto";

const BASE32_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/1/I/O/L — unambiguous on a phone screen

/** "TRX-XXXXXXXX-NG" style reference (8 random base32 chars). Old 5-digit
 *  numeric references (e.g. "TRX-89234-NG") keep resolving — this only
 *  changes what new transactions are issued. */
export function generateReference(): string {
  let code = "";
  for (let i = 0; i < 8; i++) {
    code += BASE32_ALPHABET[crypto.randomInt(0, BASE32_ALPHABET.length)];
  }
  return `TRX-${code}-NG`;
}
