import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { getPlatformConfig } from "@/lib/config";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const config = await getPlatformConfig();
  return {
    title: `${config.platformName} — Secure Escrow for Social Commerce`,
    description:
      "Hold buyer funds in escrow until delivery is verified. Built for Nigerian WhatsApp, Instagram and TikTok vendors.",
  };
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const config = await getPlatformConfig();

  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background text-foreground">
        {config.announcementBanner && (
          <div className="bg-amber-500 px-4 py-2 text-center text-sm font-medium text-white">
            {config.announcementBanner}
          </div>
        )}
        {children}
      </body>
    </html>
  );
}
