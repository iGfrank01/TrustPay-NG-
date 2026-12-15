"use server";

import { z } from "zod";
import { randomBytes } from "crypto";
import { redirect } from "next/navigation";
import { Prisma, type User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createSession, createPendingMfaSession, destroySession, bumpSessionVersion } from "@/lib/session";
import { hashPassword, verifyPassword } from "@/lib/password";
import { getPlatformConfig, type PlatformConfig } from "@/lib/config";
import { sendPasswordResetLink, sendSignupOtp } from "@/lib/notify";
import { normalizeNigerianPhone } from "@/lib/phone";
import { generateWithdrawalOtp } from "@/lib/otp";
import { koboToNaira } from "@/lib/money";
import { MAX_OTP_ATTEMPTS, hashSecret } from "@/lib/secretCodec";
import { logAdminAction } from "@/lib/audit";
import {
  checkRateLimit,
  clearRateLimit,
  emailBucket,
  ipBucket,
  getClientIp,
  RATE_LIMIT_MESSAGE,
} from "@/lib/rateLimit";

/** Shared login-attempt limiter for both seller and admin sign-in: counts
 *  every attempt (not just failures) per email and per IP, so a distributed
 *  brute force against one account, or a single IP spraying many accounts,
 *  both get throttled. */
async function checkLoginRateLimit(prefix: string, email: string): Promise<string | null> {
  const ip = await getClientIp();
  const byEmail = await checkRateLimit(emailBucket(prefix, email), 10, 15 * 60);
  if (!byEmail.allowed) return RATE_LIMIT_MESSAGE;
  const byIp = await checkRateLimit(ipBucket(prefix, ip), 30, 15 * 60);
  if (!byIp.allowed) return RATE_LIMIT_MESSAGE;
  return null;
}

const PHONE_REGEX = /^(\+234|0)[789][01]\d{8}$/;

/** Generates, hashes and stores a fresh sign-up OTP, then sends it — shared
 *  by both the sign-up path and a direct sign-in attempt on an as-yet
 *  unverified account. Expiry is config-driven (same pattern as the
 *  withdrawal OTP's withdrawalOtpExpiryMinutes). */
async function sendAccountSignupOtp(
  user: User,
  config: PlatformConfig
): Promise<{ testOtp?: string; deliveryError?: string }> {
  const otp = generateWithdrawalOtp(); // same 6-digit generator, different purpose
  const signupOtpHash = await hashPassword(otp);
  const signupOtpExpiresAt = new Date(
    Date.now() + config.signupOtpExpiryMinutes * 60 * 1000
  );

  await prisma.user.update({
    where: { id: user.id },
    data: { signupOtpHash, signupOtpExpiresAt, signupOtpAttempts: 0 },
  });

  const { delivered, error } = await sendSignupOtp({
    email: user.email,
    phone: user.phone,
    otp,
    platformName: config.platformName,
    expiryMinutes: config.signupOtpExpiryMinutes,
  });

  return {
    // A real provider error (e.g. Resend's domain not verified) is shown to
    // the user in every environment; the dev-only test code is only for the
    // normal "no provider configured at all" case, never alongside an error.
    testOtp: !delivered && !error && process.env.NODE_ENV !== "production" ? otp : undefined,
    deliveryError: error,
  };
}

/** Credits a referrer's one-time signup bonus. Naturally idempotent: only
 *  ever called from the moment emailVerifiedAt transitions null -> set. */
async function creditReferralSignupBonus(
  tx: Prisma.TransactionClient,
  referrerId: string
): Promise<void> {
  const config = await getPlatformConfig();
  if (config.referralBonusKobo <= 0) return;

  const bonus = koboToNaira(config.referralBonusKobo);
  const referrer = await tx.user.update({
    where: { id: referrerId },
    data: { walletBalance: { increment: bonus } },
  });
  await tx.ledgerEntry.create({
    data: {
      userId: referrerId,
      type: "CREDIT",
      amount: bonus,
      balanceAfter: referrer.walletBalance,
      description: "Referral signup bonus",
    },
  });
}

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
  pendingVerification?: boolean;
  email?: string;
  testOtp?: string;
  deliveryError?: string;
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

  const rateLimitError = await checkLoginRateLimit("seller-login", email);
  if (rateLimitError) return { error: rateLimitError };

  const config = await getPlatformConfig();

  let user = await prisma.user.findUnique({ where: { email } });
  let isNewAccount = false;

  if (user) {
    if (user.role !== "SELLER") {
      return { error: "This email is registered as a buyer, not a seller" };
    }
    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) return { error: "Incorrect password" };
    if (user.isSuspended) {
      return {
        error:
          user.suspendedReason ??
          `Your account has been suspended. Contact support at ${config.supportEmail}.`,
      };
    }
  } else {
    if (!config.allowNewSignups) {
      return { error: "New sign-ups are temporarily closed. Please check back later." };
    }

    if (!phone || !PHONE_REGEX.test(phone)) {
      return { error: "Enter a valid Nigerian phone number" };
    }
    if (!fullName || fullName.trim().length < 2) {
      return { error: "Enter your full name" };
    }

    const normalizedPhone = normalizeNigerianPhone(phone);
    const phoneTaken = await prisma.user.findUnique({ where: { phone: normalizedPhone } });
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
        phone: normalizedPhone,
        fullName,
        businessName,
        role: "SELLER",
        referredById,
        emailVerifiedAt: config.requireSignupOtp ? null : new Date(),
      },
    });
    isNewAccount = true;

    if (!config.requireSignupOtp && referredById) {
      await prisma.$transaction((tx) => creditReferralSignupBonus(tx, referredById!));
    }
  }

  // Gate on verification — covers both a brand-new signup (when OTP is
  // required) and a direct sign-in attempt on an existing-but-unverified
  // account (e.g. they closed the tab before entering the code last time).
  if (config.requireSignupOtp && !user.emailVerifiedAt) {
    const { testOtp, deliveryError } = await sendAccountSignupOtp(user, config);
    if (isNewAccount) {
      // Stay on an inline state rather than redirecting, so the dev
      // test-OTP notice (when shown) isn't lost to a navigation.
      return { pendingVerification: true, email: user.email, testOtp, deliveryError };
    }
    const testOtpParam = testOtp ? `&testOtp=${encodeURIComponent(testOtp)}` : "";
    const deliveryErrorParam = deliveryError
      ? `&deliveryError=${encodeURIComponent(deliveryError)}`
      : "";
    redirect(
      `/verify-signup?email=${encodeURIComponent(user.email)}${testOtpParam}${deliveryErrorParam}`
    );
  }

  await clearRateLimit(emailBucket("seller-login", email));
  await createSession(user.id);
  redirect("/dashboard/seller");
}

export interface SignupOtpState {
  error?: string;
  testOtp?: string;
  deliveryError?: string;
}

const verifySignupOtpSchema = z.object({
  email: z.string().email("Enter a valid email"),
  otp: z.string().length(6, "Enter the 6-digit code"),
});

/** Confirms a sign-up/sign-in OTP, activates the account, credits any
 *  pending referral bonus, and starts the session. */
export async function verifySignupOtpAction(
  _prevState: SignupOtpState,
  formData: FormData
): Promise<SignupOtpState> {
  const parsed = verifySignupOtpSchema.safeParse({
    email: formData.get("email"),
    otp: formData.get("otp"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { email, otp } = parsed.data;

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.signupOtpHash || !user.signupOtpExpiresAt) {
    return { error: "No pending verification found for this email. Please sign up again." };
  }
  if (user.signupOtpAttempts >= MAX_OTP_ATTEMPTS) {
    return { error: "Too many wrong attempts. Tap Resend Code to get a new one." };
  }
  if (user.signupOtpExpiresAt < new Date()) {
    return { error: "This code has expired. Tap Resend Code to get a new one." };
  }
  const capturedHash = user.signupOtpHash;
  const valid = await verifyPassword(otp, capturedHash);
  if (!valid) {
    // Postgres serializes concurrent `increment`s on the same row via its
    // own row lock, so parallel wrong guesses genuinely accumulate instead
    // of each one computing "attempts + 1" off the same stale read and
    // clobbering each other down to effectively one try per batch.
    const incremented = await prisma.user.updateMany({
      where: { id: user.id, signupOtpHash: capturedHash },
      data: { signupOtpAttempts: { increment: 1 } },
    });
    let voided = false;
    if (incremented.count === 1) {
      const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      voided = after.signupOtpAttempts >= MAX_OTP_ATTEMPTS;
      if (voided) {
        await prisma.user.updateMany({
          where: { id: user.id, signupOtpHash: capturedHash },
          data: { signupOtpHash: null, signupOtpExpiresAt: null },
        });
      }
    }
    return {
      error: voided
        ? "Too many wrong attempts. Tap Resend Code to get a new one."
        : "Incorrect code. Please try again.",
    };
  }

  await prisma.$transaction(async (tx) => {
    const verified = await tx.user.update({
      where: { id: user.id },
      data: { emailVerifiedAt: new Date(), signupOtpHash: null, signupOtpExpiresAt: null },
    });
    if (verified.referredById) {
      await creditReferralSignupBonus(tx, verified.referredById);
    }
  });

  await createSession(user.id);
  redirect(user.role === "ADMIN" ? "/dashboard/admin" : "/dashboard/seller");
}

const resendSignupOtpSchema = z.object({
  email: z.string().email("Enter a valid email"),
});

/** Resends a fresh sign-up OTP, enforcing the cooldown server-side (derived
 *  from the stored expiry rather than a separate "last sent" column). */
export async function resendSignupOtpAction(
  _prevState: SignupOtpState,
  formData: FormData
): Promise<SignupOtpState> {
  const parsed = resendSignupOtpSchema.safeParse({ email: formData.get("email") });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
  if (!user) {
    return { error: "No pending verification found for this email. Please sign up again." };
  }
  if (user.emailVerifiedAt) {
    return { error: "This account is already verified. Please sign in." };
  }

  const config = await getPlatformConfig();

  if (user.signupOtpExpiresAt) {
    const cooldownRemaining =
      user.signupOtpExpiresAt.getTime() -
      Date.now() -
      (config.signupOtpExpiryMinutes * 60 * 1000 - config.signupOtpResendCooldownSeconds * 1000);
    if (cooldownRemaining > 0) {
      return {
        error: `Please wait ${Math.ceil(cooldownRemaining / 1000)}s before requesting a new code.`,
      };
    }
  }

  const { testOtp, deliveryError } = await sendAccountSignupOtp(user, config);
  return { testOtp, deliveryError };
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

  const rateLimitError = await checkLoginRateLimit("forgot-password", parsed.data.email);
  if (rateLimitError) return { error: rateLimitError };

  const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });

  // Never reveal whether an account exists for this email — same success
  // message either way, just without a token to show in dev mode. Admins
  // are allowed through this same flow (resetPasswordAction below routes
  // an MFA-enabled admin to /admin/mfa/verify afterward, same as a normal
  // password login, so this can never itself be an MFA bypass).
  if (!user || (user.role !== "SELLER" && user.role !== "ADMIN")) {
    return { success: true };
  }

  const token = randomBytes(32).toString("hex");
  const passwordResetExpiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);

  // Only the sha256 is stored — a DB read (backup, replica, dump) can never
  // hand over a usable reset token the way a plaintext column would.
  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordResetTokenHash: hashSecret(token),
      passwordResetToken: null,
      passwordResetExpiresAt,
    },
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

  const user = await prisma.user.findUnique({ where: { passwordResetTokenHash: hashSecret(token) } });
  if (!user || !user.passwordResetExpiresAt || user.passwordResetExpiresAt < new Date()) {
    return { error: "This reset link is invalid or has expired. Request a new one." };
  }

  const passwordHash = await hashPassword(password);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        passwordResetToken: null,
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
      },
    });
    // Invalidate any session cookie issued before this reset — if the
    // account was compromised, this is the moment that must lock the
    // attacker's existing session out, not just block new logins.
    await bumpSessionVersion(tx, user.id);
    if (user.role === "ADMIN") {
      await logAdminAction(tx, {
        adminId: user.id,
        action: "PASSWORD_RESET_VIA_EMAIL_LINK",
        targetType: "User",
        targetId: user.id,
      });
    }
  });

  // An MFA-enabled admin must still clear the TOTP/recovery-code check
  // after a password reset — otherwise email-based reset would be a
  // straight bypass of the second factor it's meant to sit alongside.
  if (user.role === "ADMIN" && user.mfaEnabled) {
    await createPendingMfaSession(user.id);
    redirect("/admin/mfa/verify");
  }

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

  const ip = await getClientIp();
  const setupKeyRateLimit = await checkRateLimit(ipBucket("admin-setup-key", ip), 10, 15 * 60);
  if (!setupKeyRateLimit.allowed) return { error: RATE_LIMIT_MESSAGE };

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
    const normalizedPhone = normalizeNigerianPhone(phone);
    const phoneTaken = await prisma.user.findUnique({ where: { phone: normalizedPhone } });
    if (phoneTaken) {
      return { error: "That phone number is already registered to another account" };
    }
    const passwordHash = await hashPassword(password);

    // Audit-found gap (this review): a brand-new admin created here
    // previously got adminRole = null, which effectiveAdminRole() resolves
    // to SUPER_ADMIN — fine as a migration-safety fallback for admins that
    // pre-date role separation, wrong for every admin created after it. The
    // very first admin ever (nobody exists yet to grant a narrower role) is
    // explicitly SUPER_ADMIN, recorded as such rather than left null.
    // Anyone self-registering with the same setup key while an admin
    // already exists gets the least-privileged role instead, so a leaked
    // ADMIN_SETUP_KEY secret can't mint an unrestricted account — an
    // existing SUPER_ADMIN must explicitly elevate them afterward.
    user = await prisma.$transaction(async (tx) => {
      // Second audit-found gap (2026-12-15 continuation): counting admins
      // OUTSIDE this transaction, with no lock, let two concurrent
      // first-time bootstrap attempts both read existingAdminCount === 0
      // before either's INSERT committed — a real race, confirmed by a
      // concurrency test (5 concurrent brand-new signups produced up to 4
      // unintended SUPER_ADMINs). A Postgres advisory lock, held for the
      // life of this transaction, serializes concurrent bootstrap attempts
      // on this one rare code path without adding any lock to the normal,
      // one-admin-at-a-time login/action flows.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('admin_bootstrap'))`;
      const existingAdminCount = await tx.user.count({ where: { role: "ADMIN" } });
      const adminRole = existingAdminCount === 0 ? "SUPER_ADMIN" : "SUPPORT_ADMIN";

      const created = await tx.user.create({
        data: {
          email,
          passwordHash,
          phone: normalizedPhone,
          fullName,
          role: "ADMIN",
          adminRole,
          emailVerifiedAt: new Date(), // admin setup is already gated by ADMIN_SETUP_KEY
        },
      });
      await logAdminAction(tx, {
        adminId: created.id,
        action: "ADMIN_SELF_REGISTERED",
        targetType: "User",
        targetId: created.id,
        newValue: { adminRole },
        notes:
          existingAdminCount === 0
            ? "First admin account — bootstrap SUPER_ADMIN"
            : "Self-registered via ADMIN_SETUP_KEY while other admins already exist — defaulted to least-privileged role, not SUPER_ADMIN",
      });
      return created;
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

  const rateLimitError = await checkLoginRateLimit("admin-login", parsed.data.email);
  if (rateLimitError) return { error: rateLimitError };

  const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
  if (!user || user.role !== "ADMIN") {
    return { error: "No admin account found for that email" };
  }

  const valid = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!valid) return { error: "Incorrect password" };

  await clearRateLimit(emailBucket("admin-login", parsed.data.email));

  // MFA-enrolled admins only get a password-verified "pending" session —
  // it grants no dashboard access until a TOTP/recovery code is also
  // verified at /admin/mfa/verify. Admins who have never enrolled (every
  // admin that pre-dates this feature) log in exactly as before, so this
  // can never lock out the only administrator.
  if (user.mfaEnabled) {
    await createPendingMfaSession(user.id);
    redirect("/admin/mfa/verify");
  }

  await createSession(user.id);
  redirect("/dashboard/admin");
}

export async function adminLogoutAction() {
  await destroySession();
  redirect("/admin/login");
}
