import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentAdmin } from "@/lib/session";
import { AdminLoginForm } from "./LoginForm";

export default async function AdminLoginPage() {
  const admin = await getCurrentAdmin();
  if (admin) redirect("/dashboard/admin");

  return (
    <div className="flex flex-1 items-center justify-center bg-slate-50 px-4 py-16">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-900/5">
        <h1 className="text-xl font-semibold text-slate-900">Admin sign-in</h1>
        <p className="mt-1 text-sm text-slate-500">
          Dispute resolution dashboard.
        </p>
        <div className="mt-6">
          <AdminLoginForm />
        </div>
        <Link
          href="/forgot-password"
          className="mt-4 block text-center text-xs text-slate-500 underline"
        >
          Forgot password?
        </Link>
        <Link
          href="/admin/setup"
          className="mt-2 block text-center text-xs text-slate-400 underline"
        >
          No admin account yet? Set one up
        </Link>
      </div>
    </div>
  );
}
