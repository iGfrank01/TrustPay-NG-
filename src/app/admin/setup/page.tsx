import { redirect } from "next/navigation";
import { getCurrentAdmin } from "@/lib/session";
import { SetupForm } from "./SetupForm";

export default async function AdminSetupPage() {
  const admin = await getCurrentAdmin();
  if (admin) redirect("/dashboard/admin");

  return (
    <div className="flex flex-1 items-center justify-center bg-slate-50 px-4 py-16">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-900/5">
        <h1 className="text-xl font-semibold text-slate-900">Admin setup</h1>
        <p className="mt-1 text-sm text-slate-500">
          One-time setup — requires the <code>ADMIN_SETUP_KEY</code> from the
          server&apos;s environment.
        </p>
        <div className="mt-6">
          <SetupForm />
        </div>
      </div>
    </div>
  );
}
