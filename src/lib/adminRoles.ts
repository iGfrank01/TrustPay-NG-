import "server-only";
import type { AdminRole } from "@prisma/client";

/**
 * Least-privilege admin sub-roles. A null `adminRole` on an existing admin
 * row (every admin created before this feature shipped) is treated as
 * SUPER_ADMIN — deliberately, so rolling this migration out can never lock
 * out the only administrator. Assign real roles to existing admins after
 * deploy; this fallback is a safety net, not the intended long-term state.
 */
export function effectiveAdminRole(user: { adminRole: AdminRole | null }): AdminRole {
  return user.adminRole ?? "SUPER_ADMIN";
}

export type SensitiveAdminAction =
  | "FORCE_RELEASE"
  | "FORCE_REFUND"
  | "WALLET_ADJUSTMENT"
  | "MANUAL_PAYOUT_APPROVAL"
  | "RESOLVE_DISPUTE"
  | "SUSPEND_USER"
  | "VERIFY_VENDOR"
  | "SET_CUSTOM_FEE"
  | "APPROVE_KYC"
  | "EDIT_PLATFORM_CONFIG"
  | "APPROVE_FINANCIAL_APPROVAL"
  | "RESET_USER_PASSWORD"
  | "SET_ADMIN_ROLE";

/**
 * Server-side authorization matrix. Checked in every sensitive server
 * action — never inferred from which UI buttons are rendered, since a
 * hidden button is not an authorization boundary.
 */
const PERMISSIONS: Record<AdminRole, Set<SensitiveAdminAction>> = {
  SUPER_ADMIN: new Set([
    "FORCE_RELEASE",
    "FORCE_REFUND",
    "WALLET_ADJUSTMENT",
    "MANUAL_PAYOUT_APPROVAL",
    "RESOLVE_DISPUTE",
    "SUSPEND_USER",
    "VERIFY_VENDOR",
    "SET_CUSTOM_FEE",
    "APPROVE_KYC",
    "EDIT_PLATFORM_CONFIG",
    "APPROVE_FINANCIAL_APPROVAL",
    "RESET_USER_PASSWORD",
    "SET_ADMIN_ROLE",
  ]),
  FINANCE_ADMIN: new Set([
    "FORCE_RELEASE",
    "FORCE_REFUND",
    "WALLET_ADJUSTMENT",
    "MANUAL_PAYOUT_APPROVAL",
    "RESOLVE_DISPUTE",
    "APPROVE_FINANCIAL_APPROVAL",
  ]),
  COMPLIANCE_ADMIN: new Set(["RESOLVE_DISPUTE", "SUSPEND_USER", "APPROVE_KYC"]),
  // Support admins can look things up and act on non-financial account state,
  // but must never independently release escrow, refund, adjust wallets, or
  // approve withdrawals — exactly the restriction the spec calls out.
  SUPPORT_ADMIN: new Set(["SUSPEND_USER", "VERIFY_VENDOR"]),
};

export function adminCan(
  user: { adminRole: AdminRole | null },
  action: SensitiveAdminAction
): boolean {
  const role = effectiveAdminRole(user);
  return PERMISSIONS[role].has(action);
}

/** Throws if the admin lacks the permission — use at the top of every
 *  sensitive server action, before touching any financial state. */
export function assertAdminCan(
  user: { adminRole: AdminRole | null },
  action: SensitiveAdminAction
): void {
  if (!adminCan(user, action)) {
    throw new Error(`Forbidden: your admin role does not permit ${action}.`);
  }
}
