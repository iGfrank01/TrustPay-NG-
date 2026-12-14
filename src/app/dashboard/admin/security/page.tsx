import { redirect } from "next/navigation";
import { getCurrentAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { startMfaEnrollmentAction } from "@/app/actions/mfa";
import { effectiveAdminRole } from "@/lib/adminRoles";
import { EnrollForm } from "./EnrollForm";
import {
  DisableMfaForm,
  RegenerateCodesForm,
  ResetOtherAdminMfaForm,
  SetAdminRoleForm,
  ChangeOwnPasswordForm,
  ResetOtherAdminPasswordForm,
} from "./ManageForms";

export default async function AdminSecurityPage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/admin/login");

  const isSuperAdmin = effectiveAdminRole(admin) === "SUPER_ADMIN";
  const otherAdmins = isSuperAdmin
    ? await prisma.user.findMany({
        where: { role: "ADMIN", id: { not: admin.id } },
        select: { id: true, email: true, fullName: true, adminRole: true, mfaEnabled: true },
        orderBy: { email: "asc" },
      })
    : [];

  return (
    <div className="mx-auto max-w-2xl space-y-6 p-4 sm:p-6">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">Security Settings</h1>
        <p className="mt-1 text-sm text-slate-500">
          Two-factor authentication (TOTP) for your admin account. Required before approving
          dual-approval financial requests.
        </p>
      </div>

      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-900/5">
        <h2 className="text-sm font-semibold text-slate-900">Change my password</h2>
        <p className="mt-1 text-xs text-slate-500">
          Changing your password signs out every other active session for your account.
        </p>
        <div className="mt-3">
          <ChangeOwnPasswordForm />
        </div>
      </div>

      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-900/5">
        {admin.mfaEnabled ? (
          <div className="space-y-4">
            <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
              Two-factor authentication is enabled on your account.
            </p>
            <RegenerateCodesForm />
            <div className="border-t border-slate-100 pt-4">
              <DisableMfaForm />
            </div>
          </div>
        ) : (
          <EnrollmentSection adminEmail={admin.email} />
        )}
      </div>

      {isSuperAdmin && (
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-900/5">
          <h2 className="text-sm font-semibold text-slate-900">Admin roles</h2>
          <p className="mt-1 text-xs text-slate-500">
            Assigns each admin&apos;s least-privilege sub-role. A new admin with no role set is
            treated as Super Admin by default — set this explicitly for every account.
          </p>
          <div className="mt-3 divide-y divide-slate-100">
            {otherAdmins.length === 0 && (
              <p className="py-2 text-xs text-slate-400">No other admin accounts yet.</p>
            )}
            {otherAdmins.map((other) => (
              <SetAdminRoleForm
                key={other.id}
                userId={other.id}
                label={`${other.fullName} · ${other.email}`}
                currentRole={other.adminRole ?? "SUPER_ADMIN"}
              />
            ))}
          </div>
        </div>
      )}

      {isSuperAdmin && (
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-900/5">
          <h2 className="text-sm font-semibold text-slate-900">
            Reset another admin&apos;s password
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Generates a new temporary password for that admin and signs out all of their
            existing sessions. Share it with them securely — it won&apos;t be shown again.
          </p>
          <div className="mt-3 divide-y divide-slate-100">
            {otherAdmins.length === 0 && (
              <p className="py-2 text-xs text-slate-400">No other admin accounts yet.</p>
            )}
            {otherAdmins.map((other) => (
              <ResetOtherAdminPasswordForm
                key={other.id}
                userId={other.id}
                label={`${other.fullName} · ${other.email}`}
              />
            ))}
          </div>
        </div>
      )}

      {isSuperAdmin && (
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-900/5">
          <h2 className="text-sm font-semibold text-slate-900">
            Reset another admin&apos;s two-factor authentication
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Only use this if an admin has lost both their authenticator device and their recovery
            codes. They will need to re-enroll from scratch afterward.
          </p>
          <div className="mt-3 divide-y divide-slate-100">
            {otherAdmins.filter((o) => o.mfaEnabled).length === 0 && (
              <p className="py-2 text-xs text-slate-400">No other admin has MFA enabled yet.</p>
            )}
            {otherAdmins
              .filter((o) => o.mfaEnabled)
              .map((other) => (
                <ResetOtherAdminMfaForm
                  key={other.id}
                  userId={other.id}
                  label={`${other.fullName} · ${other.email}`}
                />
              ))}
          </div>
        </div>
      )}
    </div>
  );
}

async function EnrollmentSection({ adminEmail }: { adminEmail: string }) {
  const enrollment = await startMfaEnrollmentAction();
  if (enrollment.error || !enrollment.qrDataUrl || !enrollment.secret) {
    return (
      <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
        {enrollment.error ?? "Could not start enrollment. Refresh and try again."}
      </p>
    );
  }

  return (
    <div>
      <p className="mb-3 text-sm text-slate-600">
        Two-factor authentication is not yet enabled for <strong>{adminEmail}</strong>.
      </p>
      <EnrollForm qrDataUrl={enrollment.qrDataUrl} secret={enrollment.secret} />
    </div>
  );
}
