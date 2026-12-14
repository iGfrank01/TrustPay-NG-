import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCurrentSeller } from "@/lib/session";
import { getPlatformConfig } from "@/lib/config";
import { LoginForm } from "./LoginForm";

export default async function LoginPage() {
  const seller = await getCurrentSeller();
  if (seller) redirect("/dashboard/seller");

  const config = await getPlatformConfig();

  return (
    <div className="flex flex-1 items-center justify-center bg-slate-50 px-4 py-16">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-900/5">
        <div className="flex justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- static vector logo, next/image's optimizer rejects SVG */}
          <img src="/logo.svg" alt={config.platformName} className="h-8 w-auto" />
        </div>
        <Suspense fallback={null}>
          <LoginForm
            allowNewSignups={config.allowNewSignups}
            signupOtpResendCooldownSeconds={config.signupOtpResendCooldownSeconds}
            platformName={config.platformName}
          />
        </Suspense>
      </div>
    </div>
  );
}
