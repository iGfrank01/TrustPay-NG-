import { redirect } from "next/navigation";
import { getCurrentAdmin, getPendingMfaUserId } from "@/lib/session";
import { MfaVerifyForm } from "./VerifyForm";

export default async function AdminMfaVerifyPage() {
  const admin = await getCurrentAdmin();
  if (admin) redirect("/dashboard/admin");

  // Not a valid mfa_pending session (expired, never started, or already
  // used) — send back to the start of login rather than showing a dead form.
  const pendingUserId = await getPendingMfaUserId();
  if (!pendingUserId) redirect("/admin/login");

  return (
    <div className="flex flex-1 items-center justify-center bg-slate-50 px-4 py-16">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-900/5">
        <h1 className="text-xl font-semibold text-slate-900">Two-factor verification</h1>
        <p className="mt-1 text-sm text-slate-500">
          Enter the 6-digit code from your authenticator app, or one of your recovery codes.
        </p>
        <div className="mt-6">
          <MfaVerifyForm />
        </div>
      </div>
    </div>
  );
}
