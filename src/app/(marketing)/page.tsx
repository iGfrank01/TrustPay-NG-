import { getPlatformConfig } from "@/lib/config";
import { Nav } from "./_components/Nav";
import { Hero } from "./_components/Hero";
import { TrustBadges } from "./_components/TrustBadges";
import { HowItWorks } from "./_components/HowItWorks";
import { FeeCalculator } from "./_components/FeeCalculator";
import { TrackOrder } from "./_components/TrackOrder";
import { Footer } from "./_components/Footer";

export default async function HomePage() {
  const config = await getPlatformConfig();
  const feeConfig = {
    feePercent: config.escrowFeePercent,
    minFeeKobo: config.minEscrowFeeKobo,
    maxFeeKobo: config.maxEscrowFeeKobo,
  };

  return (
    <div className="flex flex-1 flex-col">
      <Nav platformName={config.platformName} />
      <Hero platformName={config.platformName} autoReleaseHours={config.autoReleaseHours} />
      <TrustBadges />
      <HowItWorks autoReleaseHours={config.autoReleaseHours} />
      <FeeCalculator feeConfig={feeConfig} />
      <TrackOrder />
      <Footer platformName={config.platformName} />
    </div>
  );
}
