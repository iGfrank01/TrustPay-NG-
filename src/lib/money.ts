// Deliberately has no dependency on @prisma/client — that pulls in Node
// built-ins that can't bundle for the client, and this file is imported from
// client components (e.g. to format a wallet balance) as well as server code.

type Money = number | string | { toString(): string };

function toNumber(amount: Money): number {
  return typeof amount === "number" ? amount : Number(amount.toString());
}

/** Naira Decimal(12,2) -> integer kobo, for the Paystack API boundary only. */
export function nairaToKobo(amount: Money): number {
  return Math.round(toNumber(amount) * 100);
}

/** Integer kobo from Paystack -> Naira amount. */
export function koboToNaira(kobo: number): number {
  return kobo / 100;
}

/** Format a Naira amount for display, e.g. "₦150,000.00". */
export function formatNaira(amount: Money): string {
  return `₦${toNumber(amount).toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
