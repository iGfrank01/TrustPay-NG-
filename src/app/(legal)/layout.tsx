import { getPlatformConfig } from "@/lib/config";
import { LegalHeader } from "./_components/LegalHeader";
import { Footer } from "../(marketing)/_components/Footer";

export default async function LegalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const config = await getPlatformConfig();

  return (
    <div className="flex flex-1 flex-col bg-slate-50">
      <LegalHeader platformName={config.platformName} />
      <div className="flex-1">{children}</div>
      <Footer platformName={config.platformName} />
    </div>
  );
}
