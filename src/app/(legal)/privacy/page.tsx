import type { Metadata } from "next";
import { getPlatformConfig } from "@/lib/config";
import { LegalDoc, LegalSection, LegalList } from "../_components/LegalDoc";

const LAST_UPDATED = "December 14, 2026";

export async function generateMetadata(): Promise<Metadata> {
  const config = await getPlatformConfig();
  return { title: `Privacy Policy — ${config.platformName}` };
}

export default async function PrivacyPage() {
  const config = await getPlatformConfig();

  return (
    <LegalDoc
      title="Privacy Policy"
      lastUpdated={LAST_UPDATED}
      intro={`${config.platformName} ("we", "us") is committed to protecting your personal data in line with Nigeria's Data Protection Act 2023 (NDPA) and the regulations of the Nigeria Data Protection Commission (NDPC). This Policy explains what we collect, why, and the rights you have over it.`}
    >
      <LegalSection heading="1. Information we collect">
        <p>We collect only what is needed to run a trustworthy escrow service:</p>
        <LegalList
          items={[
            "Identity and contact details — full name, phone number, email address, and business name (for sellers).",
            "Delivery details — the buyer's delivery address and phone number for each order.",
            "KYC verification documents — for seller tier upgrades, a National Identification Number (NIN) or Bank Verification Number (BVN), or CAC business registration documents, and the associated identity/registration document image.",
            "Bank account details — seller payout bank account, and a buyer's refund bank account where one is required, each resolved and verified through Paystack.",
            "Order and transaction data — escrow link details, payment and payout history, dispute records and messages.",
            "Photo/video evidence and its metadata — dispatch proof, delivery/receipt photos, and dispute evidence, together with technical metadata we check at upload (file hash, capture timestamp, device information where present) used to keep that evidence trustworthy.",
          ]}
        />
      </LegalSection>

      <LegalSection heading="2. Why we process this data">
        <LegalList
          items={[
            "Fraud and abuse prevention — verifying identities, detecting reused or manipulated evidence photos, and screening suspicious accounts or transactions.",
            "Payment and payout processing — funding escrow, releasing funds, and paying sellers and refunded buyers, all through our payment processor, Paystack.",
            "Dispute resolution — showing dispatch and delivery evidence to the other party and to TrustPay NG admins when a dispute is raised, so it can be fairly resolved.",
            "Service operation and communication — sending delivery OTPs, order status updates and receipts, and responding to support requests.",
            "Legal compliance — maintaining records required under Nigerian financial and consumer-protection law.",
          ]}
        />
      </LegalSection>

      <LegalSection heading="3. How your data and files are stored">
        <p>
          Dispatch proof, delivery/receipt photos and KYC documents are stored in a private
          storage bucket that is never directly reachable by the public internet. Every file is
          encrypted at rest and in transit by our storage provider. Instead of a permanent public
          link, each file is served only through a short-lived, cryptographically signed URL
          generated the moment it is actually shown to an authorized party (the order&apos;s
          buyer or seller, or a TrustPay NG admin reviewing a dispute) — the link expires within
          minutes.
          GPS location data embedded in a photo is stripped before any copy of it is ever shown to
          the counterparty or an admin; only the unmodified original is kept privately for
          investigation if a dispute requires it.
        </p>
      </LegalSection>

      <LegalSection heading="4. Data retention">
        <p>
          We retain transaction, payment and dispute records for as long as your account is
          active and for a reasonable period afterward to meet our legal, accounting and
          fraud-prevention obligations under Nigerian law. KYC documents are retained only for as
          long as needed to support the verification tier they were submitted for, or as required
          by applicable financial-services recordkeeping rules. You may request deletion of
          personal data that we are not legally required to retain (see Section 5).
        </p>
      </LegalSection>

      <LegalSection heading="5. Your rights">
        <p>Under the NDPA, you have the right to:</p>
        <LegalList
          items={[
            "Access the personal data we hold about you.",
            "Request correction of inaccurate or incomplete data.",
            "Request deletion of data we no longer have a legal basis to keep.",
            "Object to, or request we restrict, certain processing.",
            "Withdraw consent for any processing based on consent, without affecting processing already carried out.",
            "Lodge a complaint with the Nigeria Data Protection Commission (NDPC) if you believe your data has been mishandled.",
          ]}
        />
        <p>
          To exercise any of these rights, contact us at{" "}
          <a href={`mailto:${config.supportEmail}`} className="font-medium text-brand hover:underline">
            {config.supportEmail}
          </a>
          . We will verify your identity before acting on a request.
        </p>
      </LegalSection>

      <LegalSection heading="6. Sharing with third parties">
        <p>
          We share only what each provider needs to do its job: payment and bank-account
          verification data with Paystack; delivery OTPs and order alerts with our SMS/WhatsApp
          and email delivery providers; and evidence/photos with the other party to a specific
          order, or with a TrustPay NG admin, only when relevant to that order or an active
          dispute. We do not sell personal data to third parties.
        </p>
      </LegalSection>

      <LegalSection heading="7. Changes to this Policy">
        <p>
          We may update this Policy as our service or Nigerian data-protection law evolves. We
          will post the revised Policy here with an updated date.
        </p>
      </LegalSection>

      <LegalSection heading="8. Contact">
        <p>
          For privacy questions or data-rights requests, contact{" "}
          <a href={`mailto:${config.supportEmail}`} className="font-medium text-brand hover:underline">
            {config.supportEmail}
          </a>
          .
        </p>
      </LegalSection>
    </LegalDoc>
  );
}
