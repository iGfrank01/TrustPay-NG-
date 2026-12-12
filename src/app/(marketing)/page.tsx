import { Nav } from "./_components/Nav";
import { Hero } from "./_components/Hero";
import { TrustBadges } from "./_components/TrustBadges";
import { HowItWorks } from "./_components/HowItWorks";
import { FeeCalculator } from "./_components/FeeCalculator";
import { Footer } from "./_components/Footer";

export default function HomePage() {
  return (
    <div className="flex flex-1 flex-col">
      <Nav />
      <Hero />
      <TrustBadges />
      <HowItWorks />
      <FeeCalculator />
      <Footer />
    </div>
  );
}
