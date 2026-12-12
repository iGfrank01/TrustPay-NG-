import Link from "next/link";
import { getPlatformConfig } from "@/lib/config";
import { ResetPasswordForm } from "./ResetPasswordForm";

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  const config = await getPlatformConfig();

  return (
    <div className="flex flex-1 items-center justify-center bg-slate-50 px-4 py-16">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-900/5">
        <div className="flex justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- static vector logo, next/image's optimizer rejects SVG */}
          <img src="/logo.svg" alt={config.platformName} className="h-8 w-auto" />
        </div>
        <div className="mt-6 text-center">
          <h1 className="text-lg font-semibold text-slate-900">Set a new password</h1>
        </div>

        <div className="mt-6">
          {token ? (
            <ResetPasswordForm token={token} />
          ) : (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              Missing reset token. Use the link from your email/SMS, or request a
              new one.
            </p>
          )}
        </div>

        <p className="mt-6 text-center text-sm text-slate-500">
          <Link href="/forgot-password" className="font-semibold text-brand hover:underline">
            Request a new link
          </Link>
        </p>
      </div>
    </div>
  );
}
