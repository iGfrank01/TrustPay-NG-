"use server";

import { z } from "zod";
import { randomBytes } from "crypto";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { createSession, destroySession } from "@/lib/session";
import { hashPassword, verifyPassword } from "@/lib/password";
import { getPlatformConfig } from "@/lib/config";
import { sendPasswordResetLink } from "@/lib/notify";

const PHONE_REGEX = /^(\+234|0)[789][01]\d{8}$/;

// phone/fullName/businessName are only required on the sign-up path (an
// email that doesn't already belong to a seller) — the sign-in form the
// returning-user UI submits never includes them.
const loginSchema = z.object({
  email: z.string().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  phone: z.string().optional(),
  fullName: z.string().optional(),
  businessName: z.string().optional(),
  ref: z.string().optional(), // referral code, sign-up path only
});

export interface LoginState {
  error?: string;
}

/**
 * Seller sign-in: looks up by email. If the account already exists, the
 * password must match its stored hash. If it doesn't, this registers a new
 * SELLER account with the supplied details and hashes the password.
 * Buyers never need this (Flow B is reference-only).
 */
export async function loginSellerAction(
  _prevState: LoginState,
  formData: FormData
): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    phone: formData.get("phone") || undefined,
    fullName: formData.get("fullName") || undefined,
    businessName: formData.get("businessName") || undefined,
    ref: formData.get("ref") || undefined,
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const { email, password, phone, fullName, businessName, ref } = parsed.data;

  let user = await prisma.user.findUnique({ where: { email } });

  if (user) {
    if (user.role !== "SELLER") {
      return { error: "This email is registered as a buyer, not a seller" };
    }
    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) return { error: "Incorrect password" };
    if (user.isSuspended) {
      const config = await getPlatformConfig();
      return {
        error:
          user.suspendedReason ??
          `Your account has been suspended. Contact support at ${config.supportEmail}.`,
      };
    }
  } else {
    const config = await getPlatformConfig();
    if (!config.allowNewSignups) {
      return { error: "New sign-ups are temporarily closed. Please check back later." };
    }

    if (!phone || !PHONE_REGEX.test(phone)) {
      return { error: "Enter a valid Nigerian phone number" };
    }
    if (!fullName || fullName.trim().length < 2) {
      return { error: "Enter your full name" };
    }

    const phoneTaken = await prisma.user.findUnique({ where: { phone } });
    if (phoneTaken) {
      return { error: "That phone number is already registered to another account" };
    }

    let referredById: string | undefined;
    if (ref) {
      const referrer = await prisma.user.findUnique({ where: { referralCode: ref } });
      if (referrer && referrer.role === "SELLER") referredById = referrer.id;
    }

    const passwordHash = await hashPassword(password);
    user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        phone,
        fullName,
        businessName,
        role: "SELLER",
        referredById,
      },
    });
  }

  await createSession(user.id);
  redirect("/dashboard/seller");
}

// ---------------------------------------------------------------------------
// Forgot / reset password (sellers)
// ---------------------------------------------------------------------------

const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000; // 1 hour

export interface ForgotPasswordState {
  error?: string;
  success?: boolean;
  devResetUrl?: string; // shown only when neither Resend nor Termii is configured
}

const forgotPasswordSchema = z.object({
  email: z.string().email("Enter a valid email"),
});

export async function requestPasswordResetAction(
  _prevState: ForgotPasswordState,
  formData: FormData
): Promise<ForgotPasswordState> {
  const parsed = forgotPasswordSchema.safeParse({ email: formData.get("email") });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });

  // Never reveal whether an account exists for this email — same success
  // message either way, just without a token to show in dev mode.
  if (!user || user.role !== "SELLER") {
    return { success: true };
  }

  const token = randomBytes(32).toString("hex");
  const passwordResetExpiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);

  await prisma.user.update({
    where: { id: user.id },
    data: { passwordResetToken: token, passwordResetExpiresAt },
  });

  const config = await getPlatformConfig();
  const resetUrl = `${process.env.NEXT_PUBLIC_APP_URL}/reset-password?token=${token}`;

  const result = await sendPasswordResetLink({
    email: user.email,
    phone: user.phone,
    resetUrl,
    platformName: config.platformName,
  });

  return { success: true, devResetUrl: result.delivered ? undefined : resetUrl };
}

export interface ResetPasswordState {
  error?: string;
}

const resetPasswordSchema = z.object({
  token: z.string().min(1, "Missing reset token"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export async function resetPasswordAction(
  _prevState: ResetPasswordState,
  formData: FormData
): Promise<ResetPasswordState> {
  const parsed = resetPasswordSchema.safeParse({
    token: formData.get("token"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { token, password } = parsed.data;

  const user = await prisma.user.findUnique({ where: { passwordResetToken: token } });
  if (!user || !user.passwordResetExpiresAt || user.passwordResetExpiresAt < new Date()) {
    return { error: "This reset link is invalid or has expired. Request a new one." };
  }

  const passwordHash = await hashPassword(password);
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash, passwordResetToken: null, passwordResetExpiresAt: null },
  });

  await createSession(user.id);
  redirect(user.role === "ADMIN" ? "/dashboard/admin" : "/dashboard/seller");
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}

// ---------------------------------------------------------------------------
// Admin auth — no self-registration: setup requires ADMIN_SETUP_KEY (a
// secret only the project owner has, set in .env), and login only matches
// an existing ADMIN-role user.
// ---------------------------------------------------------------------------

const adminSetupSchema = z.object({
  email: z.string().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  phone: z
    .string()
    .regex(/^(\+234|0)[789][01]\d{8}$/, "Enter a valid Nigerian phone number"),
  fullName: z.string().min(2, "Enter your full name"),
  setupKey: z.string().min(1, "Enter the setup key"),
});

export async function adminSetupAction(
  _prevState: LoginState,
  formData: FormData
): Promise<LoginState> {
  const expectedKey = process.env.ADMIN_SETUP_KEY;
  if (!expectedKey) {
    return { error: "Admin setup is not configured on this server" };
  }

  const parsed = adminSetupSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    phone: formData.get("phone"),
    fullName: formData.get("fullName"),
    setupKey: formData.get("setupKey"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  if (parsed.data.setupKey !== expectedKey) {
    return { error: "Incorrect setup key" };
  }

  const { email, password, phone, fullName } = parsed.data;

  let user = await prisma.user.findUnique({ where: { email } });
  if (user && user.role !== "ADMIN") {
    return { error: "This email is already registered with a different role" };
  }

  if (user) {
    // Re-provisioning an existing admin still requires their real password,
    // not just the setup key — the key alone no longer grants a free session.
    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) return { error: "Incorrect password for existing admin account" };
  } else {
    const phoneTaken = await prisma.user.findUnique({ where: { phone } });
    if (phoneTaken) {
      return { error: "That phone number is already registered to another account" };
    }
    const passwordHash = await hashPassword(password);
    user = await prisma.user.create({
      data: { email, passwordHash, phone, fullName, role: "ADMIN" },
    });
  }

  await createSession(user.id);
  redirect("/dashboard/admin");
}

const adminLoginSchema = z.object({
  email: z.string().email("Enter a valid email"),
  password: z.string().min(1, "Enter your password"),
});

export async function adminLoginAction(
  _prevState: LoginState,
  formData: FormData
): Promise<LoginState> {
  const parsed = adminLoginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
  if (!user || user.role !== "ADMIN") {
    return { error: "No admin account found for that email" };
  }

  const valid = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!valid) return { error: "Incorrect password" };

  await createSession(user.id);
  redirect("/dashboard/admin");
}

export async function adminLogoutAction() {
  await destroySession();
  redirect("/admin/login");
}
