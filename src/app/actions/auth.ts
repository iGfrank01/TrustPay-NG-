"use server";

import { z } from "zod";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { createSession, destroySession } from "@/lib/session";
import { hashPassword, verifyPassword } from "@/lib/password";
import { getPlatformConfig } from "@/lib/config";

const loginSchema = z.object({
  email: z.string().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  phone: z
    .string()
    .regex(/^(\+234|0)[789][01]\d{8}$/, "Enter a valid Nigerian phone number"),
  fullName: z.string().min(2, "Enter your full name"),
  businessName: z.string().optional(),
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
    phone: formData.get("phone"),
    fullName: formData.get("fullName"),
    businessName: formData.get("businessName") || undefined,
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const { email, password, phone, fullName, businessName } = parsed.data;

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

    const phoneTaken = await prisma.user.findUnique({ where: { phone } });
    if (phoneTaken) {
      return { error: "That phone number is already registered to another account" };
    }

    const passwordHash = await hashPassword(password);
    user = await prisma.user.create({
      data: { email, passwordHash, phone, fullName, businessName, role: "SELLER" },
    });
  }

  await createSession(user.id);
  redirect("/dashboard/seller");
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
