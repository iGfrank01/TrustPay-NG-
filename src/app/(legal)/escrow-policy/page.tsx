import type { Metadata } from "next";
import { getPlatformConfig } from "@/lib/config";
import { formatNaira, koboToNaira } from "@/lib/money";
import { LegalDoc, LegalSection, LegalList } from "../_components/LegalDoc";

const LAST_UPDATED = "December 14, 2026";

export async function generateMetadata(): Promise<Metadata> {
  const config = await getPlatformConfig();
  return { title: `Escrow, Inspection & Dispute Resolution Policy — ${config.platformName}` };
}

export default async function EscrowPolicyPage() {
  const config = await getPlatformConfig();

  return (
    <LegalDoc
      title="Escrow, Inspection & Dispute Resolution Policy"
      lastUpdated={LAST_UPDATED}
      intro={`This Policy explains, in plain English, exactly how ${config.platformName} holds and releases your money, how long you have to inspect an item, and how we resolve a disagreement between a buyer and a seller.`}
    >
      <LegalSection heading="1. How funds are held">
        <p>
          When a buyer pays an escrow link, the money is collected through Paystack and held by{" "}
          {config.platformName} — it does not reach the seller&apos;s bank account at checkout.
          The seller is simply notified that the order is funded and told to ship. Funds are only
          released to the seller&apos;s wallet, and from there to their bank account, once the order
          is confirmed delivered under this Policy.
        </p>
      </LegalSection>

      <LegalSection heading="2. Full Escrow vs. Commitment Deposit">
        <p>A seller chooses one of two payment modes when creating an escrow link:</p>
        <LegalList
          items={[
            <>
              <strong>Full Escrow</strong> — the buyer pays the full item price, delivery fee and
              escrow fee upfront. The entire amount is held until delivery is confirmed.
            </>,
            <>
              <strong>Commitment Deposit</strong> — the buyer pays the delivery fee, a
              configurable deposit percentage of the item price, and the escrow fee upfront, with
              the remaining balance due on delivery. The deposit is held in escrow the same way a
              Full Escrow payment is; the balance is a separate arrangement settled directly
              between buyer and seller at handover and is not held by {config.platformName}.
            </>,
          ]}
        />
      </LegalSection>

      <LegalSection heading="3. Dispatch and delivery handover">
        <p>
          Once funded, the seller must upload genuine photo or video dispatch proof before
          marking the order shipped. At handover, the buyer shares a 4-digit delivery OTP — known
          only to the buyer — with the seller or rider to confirm the item has physically
          reached them. Entering the OTP starts the inspection window below.
        </p>
      </LegalSection>

      <LegalSection heading={`4. The ${config.autoReleaseHours}-hour inspection window`}>
        <p>
          From the moment the OTP is entered, the buyer has {config.autoReleaseHours} hours to
          inspect the item and either confirm receipt or raise a dispute. Funds release to the
          seller automatically once this window lapses with no dispute raised — this auto-release
          is a fallback for an inactive buyer, not a substitute for actually inspecting the item,
          and we encourage every buyer to confirm or dispute as soon as they have checked their
          order. Tapping &quot;Confirm Item Received&quot; releases funds immediately, before the window
          ends, if the buyer is satisfied sooner.
        </p>
      </LegalSection>

      <LegalSection heading="5. Photo evidence is mandatory">
        <p>
          Both the seller&apos;s dispatch proof and the buyer&apos;s delivery-confirmation photo are
          required, and both are automatically checked for quality and authenticity before being
          accepted — a photo that is too dark, too blurry, a screenshot, or a duplicate of one
          already used on another order is rejected on the spot so it can be retaken. This
          evidence is what a dispute is actually decided on, so submit a real, live photo of the
          item, not a stock or reused image.
        </p>
      </LegalSection>

      <LegalSection heading="6. Raising a dispute">
        <p>
          If something is wrong — the item is damaged, counterfeit, materially different from
          its description, or never arrived — the buyer can open a dispute within the inspection
          window, attaching their own evidence. Opening a dispute immediately freezes the order&apos;s
          funds and removes it from the auto-release timer.
        </p>
      </LegalSection>

      <LegalSection heading="7. Mutual resolution first">
        <p>
          Once a dispute is open, both the buyer and seller can message each other and exchange
          counter-evidence directly in the order&apos;s dispute room. Many disputes are resolved this
          way — a seller offering a partial refund the buyer accepts, or evidence that clears up a
          misunderstanding — without needing an admin to step in.
        </p>
      </LegalSection>

      <LegalSection heading="8. Admin arbitration — final and binding">
        <p>
          If the buyer and seller cannot agree, a {config.platformName} admin reviews both
          parties&apos; evidence — dispatch proof against delivery/dispute evidence, including the
          forensic details (upload time, capture metadata, and whether a photo was flagged as
          reused or questionable) attached to each photo — and resolves the dispute one of three
          ways:
        </p>
        <LegalList
          items={[
            <>
              <strong>Release to Seller</strong> — the dispute is unfounded; the seller is paid in
              full, exactly as a normal buyer confirmation would pay them.
            </>,
            <>
              <strong>Delivery Protection payout</strong> — the item matches what was ordered but
              the buyer changed their mind or was unavailable to receive it; only the delivery fee
              is paid to the seller from escrow, and the item price is refunded to the buyer.
            </>,
            <>
              <strong>Refund Buyer</strong> — the item was wrong, counterfeit or damaged; the
              buyer is fully refunded and the seller receives nothing from that order.
            </>,
          ]}
        />
        <p>
          The admin&apos;s decision is final and binding on both parties for the purposes of releasing
          escrowed funds. A refund is paid only to the buyer&apos;s own verified bank account, as
          required by our strict name-matching rule — never to any other account.
        </p>
      </LegalSection>

      <LegalSection heading="9. Escrow fee">
        <p>
          A {config.escrowFeePercent}% escrow fee (between{" "}
          {formatNaira(koboToNaira(config.minEscrowFeeKobo))} and{" "}
          {formatNaira(koboToNaira(config.maxEscrowFeeKobo))} per order) applies regardless of how
          an order is resolved, and is disclosed to the buyer before they pay.
        </p>
      </LegalSection>

      <LegalSection heading="10. Related policies">
        <p>
          This Policy should be read together with our{" "}
          <a href="/terms" className="font-medium text-brand hover:underline">
            Terms of Service
          </a>{" "}
          and{" "}
          <a href="/privacy" className="font-medium text-brand hover:underline">
            Privacy Policy
          </a>
          . For questions, contact{" "}
          <a href={`mailto:${config.supportEmail}`} className="font-medium text-brand hover:underline">
            {config.supportEmail}
          </a>
          .
        </p>
      </LegalSection>
    </LegalDoc>
  );
}
