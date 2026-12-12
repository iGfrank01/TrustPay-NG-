import { redirect } from "next/navigation";
import { getCurrentSeller } from "@/lib/session";
import { LoginForm } from "./LoginForm";

export default async function LoginPage() {
  const seller = await getCurrentSeller();
  if (seller) redirect("/dashboard/seller");

  return (
    <div className="flex flex-1 items-center justify-center bg-slate-50 px-4 py-16">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-900/5">
        <h1 className="text-xl font-semibold text-slate-900">
          Seller sign-in
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Create escrow links, track orders and withdraw your earnings.
        </p>
        <div className="mt-6">
          <LoginForm />
        </div>
      </div>
    </div>
  );
}
