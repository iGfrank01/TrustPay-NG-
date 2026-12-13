import { getPlatformConfig } from "@/lib/config";
import { SignupOtpStep } from "@/components/SignupOtpStep";

export default async function VerifySignupPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string; testOtp?: string; deliveryError?: string }>;
}) {
  const { email, testOtp, deliveryError } = await searchParams;
  const config = await getPlatformConfig();

  if (!email) {
    return (
      <div className="flex flex-1 items-center justify-center bg-slate-50 px-4 py-16">
        <p className="text-sm text-slate-500">
          Missing email. Please{" "}
          <a href="/login" className="font-medium text-brand hover:underline">
            sign in
          </a>{" "}
          again.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-1 items-center justify-center bg-slate-50 px-4 py-16">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-900/5">
        <div className="flex justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- static vector logo, next/image's optimizer rejects SVG */}
          <img src="/logo.svg" alt={config.platformName} className="h-8 w-auto" />
        </div>
        <SignupOtpStep
          email={email}
          initialTestOtp={testOtp}
          initialDeliveryError={deliveryError}
          resendCooldownSeconds={config.signupOtpResendCooldownSeconds}
        />
      </div>
    </div>
  );
}
