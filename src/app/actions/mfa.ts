"use server";

import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin, getPendingMfaUserId, createSession } from "@/lib/session";
import { verifyPassword } from "@/lib/password";
import { effectiveAdminRole } from "@/lib/adminRoles";
import {
  generateMfaSecret,
  encryptMfaSecret,
  decryptMfaSecret,
  buildEnrollmentQrDataUrl,
  verifyTotpCode,
  generateRecoveryCodes,
  hashRecoveryCode,
  recoveryCodeMatches,
  checkMfaRateLimit,
} from "@/lib/mfa";
import { logAdminAction } from "@/lib/audit";

/**
 * Admin TOTP MFA: enrollment, login verification, and recovery/reset.
 * mfaEnabled only ever flips to true inside confirmMfaEnrollmentAction,
 * after a real code has been checked — generating/storing the secret here
 * never by itself grants or changes anything about how an admin logs in,
 * so an interrupted enrollment can never lock anyone out.
 */

export interface MfaStartState {
  error?: string;
  qrDataUrl?: string;
  otpauthUri?: string;
  secret?: string;
}

/** Begins (or resumes) enrollment. Reuses an already-stored-but-unconfirmed
 *  secret if one exists, so a QR code the admin already scanned keeps
 *  working instead of silently going stale on a page refresh. */
export async function startMfaEnrollmentAction(): Promise<MfaStartState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  if (admin.mfaEnabled) return { error: "Two-factor authentication is already enabled" };

  let secret = admin.mfaSecretEncrypted ? decryptMfaSecret(admin.mfaSecretEncrypted) : null;
  if (!secret) {
    secret = generateMfaSecret();
    await prisma.user.update({
      where: { id: admin.id },
      data: { mfaSecretEncrypted: encryptMfaSecret(secret) },
    });
  }

  const { qrDataUrl, otpauthUri } = await buildEnrollmentQrDataUrl(secret, admin.email);
  return { qrDataUrl, otpauthUri, secret };
}

export interface MfaConfirmState {
  error?: string;
  success?: boolean;
  recoveryCodes?: string[];
}

const confirmSchema = z.object({
  totpCode: z.string().min(6, "Enter the 6-digit code from your authenticator app"),
});

/** Confirms enrollment: the first real code proves the admin actually has
 *  the secret in a working authenticator app before MFA starts being
 *  enforced. Issues one-time recovery codes in the same step. */
export async function confirmMfaEnrollmentAction(
  _prevState: MfaConfirmState,
  formData: FormData
): Promise<MfaConfirmState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  if (admin.mfaEnabled) return { error: "Two-factor authentication is already enabled" };
  if (!admin.mfaSecretEncrypted) return { error: "Start enrollment again" };

  const parsed = confirmSchema.safeParse({ totpCode: formData.get("totpCode") });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const { allowed } = await checkMfaRateLimit(admin.id);
  if (!allowed) return { error: "Too many attempts. Please wait a few minutes and try again." };

  const secret = decryptMfaSecret(admin.mfaSecretEncrypted);
  if (!secret) return { error: "Your enrollment secret was corrupted — start again" };

  const check = verifyTotpCode(secret, parsed.data.totpCode, admin.email, null);
  if (!check.valid) {
    return { error: "Incorrect code — check your authenticator app and try again" };
  }

  const recoveryCodes = generateRecoveryCodes();
  const hashes = await Promise.all(recoveryCodes.map(hashRecoveryCode));

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: admin.id },
      data: {
        mfaEnabled: true,
        mfaEnrolledAt: new Date(),
        mfaLastUsedCounter: check.usedCounter,
      },
    });
    await tx.adminRecoveryCode.createMany({
      data: hashes.map((codeHash) => ({ userId: admin.id, codeHash })),
    });
    await logAdminAction(tx, {
      adminId: admin.id,
      action: "MFA_ENROLLED",
      targetType: "User",
      targetId: admin.id,
    });
  });

  revalidatePath("/dashboard/admin/security");
  return { success: true, recoveryCodes };
}

export interface MfaVerifyState {
  error?: string;
}

const verifySchema = z.object({
  code: z.string().min(6, "Enter your 6-digit code or 10-character recovery code"),
});

/** Completes login for an MFA-pending session. Accepts either a 6-digit
 *  TOTP code or a one-time recovery code (distinguished by length, since a
 *  TOTP code is always exactly 6 digits). Only this — never a password
 *  alone — can turn a "mfa_pending" session into a full one. */
export async function verifyMfaLoginAction(
  _prevState: MfaVerifyState,
  formData: FormData
): Promise<MfaVerifyState> {
  const userId = await getPendingMfaUserId();
  if (!userId) {
    redirect("/admin/login");
  }

  const parsed = verifySchema.safeParse({ code: formData.get("code") });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const { allowed } = await checkMfaRateLimit(userId);
  if (!allowed) return { error: "Too many attempts. Please wait a few minutes and try again." };

  const admin = await prisma.user.findUnique({ where: { id: userId } });
  if (!admin || admin.role !== "ADMIN" || !admin.mfaEnabled || !admin.mfaSecretEncrypted) {
    redirect("/admin/login");
  }

  const raw = parsed.data.code.trim();
  const isRecoveryCode = raw.replace(/[^A-Za-z0-9]/g, "").length >= 10;

  if (isRecoveryCode) {
    const unusedCodes = await prisma.adminRecoveryCode.findMany({
      where: { userId, usedAt: null },
    });
    let matchedId: string | null = null;
    for (const candidate of unusedCodes) {
      if (await recoveryCodeMatches(raw, candidate.codeHash)) {
        matchedId = candidate.id;
        break;
      }
    }
    if (!matchedId) return { error: "Incorrect or already-used recovery code" };

    await prisma.$transaction(async (tx) => {
      await tx.adminRecoveryCode.update({
        where: { id: matchedId! },
        data: { usedAt: new Date() },
      });
      await logAdminAction(tx, {
        adminId: userId,
        action: "MFA_RECOVERY_CODE_USED",
        targetType: "User",
        targetId: userId,
      });
    });
  } else {
    const secret = decryptMfaSecret(admin.mfaSecretEncrypted);
    if (!secret) return { error: "Could not verify your code. Contact a super admin." };

    const check = verifyTotpCode(secret, raw, admin.email, admin.mfaLastUsedCounter);
    if (!check.valid) return { error: "Incorrect or already-used authenticator code" };

    await prisma.user.update({
      where: { id: userId },
      data: { mfaLastUsedCounter: check.usedCounter },
    });
  }

  await logAdminAction(prisma, {
    adminId: userId,
    action: "MFA_VERIFIED_LOGIN",
    targetType: "User",
    targetId: userId,
  });

  await createSession(userId);
  redirect("/dashboard/admin");
}

export interface MfaDisableState {
  error?: string;
  success?: boolean;
}

const disableSchema = z.object({
  password: z.string().min(1, "Enter your password"),
  totpCode: z.string().min(6, "Enter a current 6-digit code"),
});

/** Self-service disable: requires both the account password AND a fresh
 *  TOTP code, so neither a stolen password nor a stolen unlocked session
 *  alone is enough to turn MFA off. */
export async function disableMfaAction(
  _prevState: MfaDisableState,
  formData: FormData
): Promise<MfaDisableState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  if (!admin.mfaEnabled || !admin.mfaSecretEncrypted) return { success: true };

  const parsed = disableSchema.safeParse({
    password: formData.get("password"),
    totpCode: formData.get("totpCode"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const { allowed } = await checkMfaRateLimit(admin.id);
  if (!allowed) return { error: "Too many attempts. Please wait a few minutes and try again." };

  const passwordOk = await verifyPassword(parsed.data.password, admin.passwordHash);
  if (!passwordOk) return { error: "Incorrect password" };

  const secret = decryptMfaSecret(admin.mfaSecretEncrypted);
  if (!secret) return { error: "Could not verify your code. Contact a super admin." };

  const check = verifyTotpCode(secret, parsed.data.totpCode, admin.email, admin.mfaLastUsedCounter);
  if (!check.valid) return { error: "Incorrect or already-used authenticator code" };

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: admin.id },
      data: {
        mfaEnabled: false,
        mfaSecretEncrypted: null,
        mfaEnrolledAt: null,
        mfaLastUsedCounter: null,
      },
    });
    await tx.adminRecoveryCode.deleteMany({ where: { userId: admin.id } });
    await logAdminAction(tx, {
      adminId: admin.id,
      action: "MFA_DISABLED",
      targetType: "User",
      targetId: admin.id,
    });
  });

  revalidatePath("/dashboard/admin/security");
  return { success: true };
}

export interface MfaRegenerateState {
  error?: string;
  recoveryCodes?: string[];
}

const regenSchema = z.object({
  totpCode: z.string().min(6, "Enter a current 6-digit code"),
});

/** Invalidates all existing recovery codes and issues a fresh set — e.g.
 *  after the admin suspects the old list was seen by someone else. */
export async function regenerateRecoveryCodesAction(
  _prevState: MfaRegenerateState,
  formData: FormData
): Promise<MfaRegenerateState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  if (!admin.mfaEnabled || !admin.mfaSecretEncrypted) {
    return { error: "Two-factor authentication is not enabled" };
  }

  const parsed = regenSchema.safeParse({ totpCode: formData.get("totpCode") });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const { allowed } = await checkMfaRateLimit(admin.id);
  if (!allowed) return { error: "Too many attempts. Please wait a few minutes and try again." };

  const secret = decryptMfaSecret(admin.mfaSecretEncrypted);
  if (!secret) return { error: "Could not verify your code. Contact a super admin." };

  const check = verifyTotpCode(secret, parsed.data.totpCode, admin.email, admin.mfaLastUsedCounter);
  if (!check.valid) return { error: "Incorrect or already-used authenticator code" };

  const recoveryCodes = generateRecoveryCodes();
  const hashes = await Promise.all(recoveryCodes.map(hashRecoveryCode));

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: admin.id },
      data: { mfaLastUsedCounter: check.usedCounter },
    });
    await tx.adminRecoveryCode.deleteMany({ where: { userId: admin.id } });
    await tx.adminRecoveryCode.createMany({
      data: hashes.map((codeHash) => ({ userId: admin.id, codeHash })),
    });
    await logAdminAction(tx, {
      adminId: admin.id,
      action: "MFA_RECOVERY_CODES_REGENERATED",
      targetType: "User",
      targetId: admin.id,
    });
  });

  revalidatePath("/dashboard/admin/security");
  return { recoveryCodes };
}

export interface MfaResetOtherState {
  error?: string;
  success?: boolean;
}

const resetOtherSchema = z.object({ userId: z.string().min(1) });

/** Lost-device-and-recovery-codes recovery path: only a SUPER_ADMIN can
 *  force-reset another admin's MFA, never their own (use disableMfaAction,
 *  which still needs a fresh code) — otherwise this would be a silent
 *  self-service MFA bypass. */
export async function resetAdminMfaAction(
  _prevState: MfaResetOtherState,
  formData: FormData
): Promise<MfaResetOtherState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in as an admin" };
  if (effectiveAdminRole(admin) !== "SUPER_ADMIN") {
    return { error: "Only a super admin can reset another admin's two-factor authentication" };
  }

  const parsed = resetOtherSchema.safeParse({ userId: formData.get("userId") });
  if (!parsed.success) return { error: "Invalid admin" };
  if (parsed.data.userId === admin.id) {
    return { error: "Use Security Settings to manage your own two-factor authentication" };
  }

  const target = await prisma.user.findUnique({ where: { id: parsed.data.userId } });
  if (!target || target.role !== "ADMIN") return { error: "Admin not found" };

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: target.id },
      data: {
        mfaEnabled: false,
        mfaSecretEncrypted: null,
        mfaEnrolledAt: null,
        mfaLastUsedCounter: null,
      },
    });
    await tx.adminRecoveryCode.deleteMany({ where: { userId: target.id } });
    await logAdminAction(tx, {
      adminId: admin.id,
      action: "MFA_RESET_BY_SUPER_ADMIN",
      targetType: "User",
      targetId: target.id,
      notes: `Two-factor authentication reset for ${target.email} by a super admin`,
    });
  });

  revalidatePath("/dashboard/admin", "layout");
  return { success: true };
}
