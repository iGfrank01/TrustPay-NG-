// No "server-only" here: imported from client components (seller order cards,
// the buyer tracker) to build wa.me deep links, as well as any server code.

/** Normalizes a Nigerian local ("0801...") or international ("+234801...") number for a wa.me link. */
export function toWhatsAppNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("234")) return digits;
  if (digits.startsWith("0")) return `234${digits.slice(1)}`;
  return digits;
}

/** A wa.me link pre-filled with `text`, addressed to a specific phone number. */
export function waLink(phone: string, text: string): string {
  return `https://wa.me/${toWhatsAppNumber(phone)}?text=${encodeURIComponent(text)}`;
}

/** A wa.me link pre-filled with `text` but no fixed recipient — opens WhatsApp's own share/contact picker. */
export function waShareLink(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
