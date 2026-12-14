import type { Metadata } from "next";
import { getPlatformConfig } from "@/lib/config";
import { LegalDoc, LegalSection, LegalList } from "../_components/LegalDoc";

const LAST_UPDATED = "December 14, 2026";

export async function generateMetadata(): Promise<Metadata> {
  const config = await getPlatformConfig();
  return { title: `Terms of Service — ${config.platformName}` };
}

export default async function TermsPage() {
  const config = await getPlatformConfig();

  return (
    <LegalDoc
      title="Terms of Service"
      lastUpdated={LAST_UPDATED}
      intro={`These Terms of Service ("Terms") govern your use of ${config.platformName} (the "Platform"), an online escrow and order-fulfilment service operated for sellers and buyers transacting over Nigerian social commerce channels such as WhatsApp, Instagram and TikTok. By creating an account, generating a payment link, or paying into escrow on the Platform, you agree to be bound by these Terms.`}
    >
      <LegalSection heading="1. We are a neutral escrow facilitator">
        <p>
          {config.platformName} is not a party to the underlying sale between a buyer and a
          seller. We do not manufacture, own, inspect, warehouse, ship or deliver any item listed
          or sold through the Platform, and we are not a logistics company or courier. We hold
          buyer funds in escrow and release them according to these Terms and our{" "}
          <a href="/escrow-policy" className="font-medium text-brand hover:underline">
            Escrow, Inspection &amp; Dispute Resolution Policy
          </a>
          . The seller alone is responsible for the item sold, its description, its condition and
          its lawful delivery to the buyer.
        </p>
      </LegalSection>

      <LegalSection heading="2. Seller obligations">
        <p>By creating an escrow link, a seller agrees to:</p>
        <LegalList
          items={[
            "Describe the item, its condition and specifications accurately and completely — the escrow link must match what is actually shipped.",
            "Dispatch only genuine, unaltered items and upload authentic photo/video dispatch proof of the actual package being shipped, taken live at the time of dispatch.",
            "Never ask or allow a buyer to pay outside the Platform for an order that was quoted, negotiated or initiated through a TrustPay NG escrow link or storefront — doing so forfeits the buyer-protection and dispute-resolution guarantees these Terms provide.",
            "Provide accurate, verified Nigerian bank account details for payout, and keep KYC information (NIN/BVN or CAC registration, as applicable to the seller's verification tier) current and truthful.",
            "Not list or sell any prohibited item (see Section 4).",
          ]}
        />
      </LegalSection>

      <LegalSection heading="3. Buyer obligations">
        <p>By paying into escrow, a buyer agrees to:</p>
        <LegalList
          items={[
            "Inspect the item promptly at the point of delivery or within the inspection window described in our Escrow Policy, before confirming receipt.",
            "Confirm delivery in good faith once satisfied, or raise a dispute within the inspection window if there is a genuine problem — funds auto-release to the seller once the window lapses with no dispute raised.",
            "Provide refund bank account details in the buyer's own name. Nigerian bank-name verification is enforced strictly: the name on the resolved bank account must match the buyer's full name on the order, so that a refund can only ever be paid back to the buyer who funded the escrow.",
            "Not threaten, coerce or attempt to extract concessions from a seller outside the Platform's dispute process.",
          ]}
        />
      </LegalSection>

      <LegalSection heading="4. Prohibited items">
        <p>
          The Platform may never be used to list, pay for, or facilitate delivery of: counterfeit
          or pirated goods; stolen property; illegal drugs or controlled substances; firearms,
          ammunition, explosives or other weapons; any item whose sale, possession or import is
          unlawful under Nigerian law. We may suspend any account and withhold or reverse any
          escrow transaction connected with a prohibited listing, and may report suspected
          unlawful activity to the relevant Nigerian authorities.
        </p>
      </LegalSection>

      <LegalSection heading="5. Escrow fee">
        <p>
          {config.platformName} charges an escrow fee of {config.escrowFeePercent}% of the item
          price on each completed transaction (subject to the minimum and maximum fee caps shown
          at checkout), payable by the seller, the buyer, or split between both as the seller
          configures when creating the escrow link. The fee is disclosed in full before the buyer
          pays, and is never changed retroactively on an order already funded.
        </p>
      </LegalSection>

      <LegalSection heading="6. Account suspension and termination">
        <p>
          We may suspend or terminate an account that violates these Terms, provides false
          information, repeatedly attempts to bypass escrow, or is the subject of credible fraud
          reports. We may withhold payout pending investigation of a disputed or suspicious
          transaction.
        </p>
      </LegalSection>

      <LegalSection heading="7. Limitation of liability">
        <p>
          To the fullest extent permitted by Nigerian law, {config.platformName} is not liable
          for the quality, legality, or safety of items sold through the Platform, for a
          seller&apos;s or buyer&apos;s conduct, or for delays or failures of third-party payment, banking or
          logistics providers outside our control. Our liability for any claim arising from use
          of the Platform is limited to the escrow fee actually earned on the transaction giving
          rise to the claim.
        </p>
      </LegalSection>

      <LegalSection heading="8. Changes to these Terms">
        <p>
          We may update these Terms from time to time. Continued use of the Platform after an
          update constitutes acceptance of the revised Terms. We will not apply a changed escrow
          fee percentage to an order that has already been funded.
        </p>
      </LegalSection>

      <LegalSection heading="9. Governing law">
        <p>
          These Terms are governed by, and construed in accordance with, the laws of the Federal
          Republic of Nigeria. Any dispute arising out of or relating to these Terms that is not
          resolved through our internal dispute process shall be subject to the exclusive
          jurisdiction of the courts of the Federal Republic of Nigeria.
        </p>
      </LegalSection>

      <LegalSection heading="10. Contact">
        <p>
          Questions about these Terms can be sent to{" "}
          <a href={`mailto:${config.supportEmail}`} className="font-medium text-brand hover:underline">
            {config.supportEmail}
          </a>
          .
        </p>
      </LegalSection>
    </LegalDoc>
  );
}
