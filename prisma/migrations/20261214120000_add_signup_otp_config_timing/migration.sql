ALTER TABLE "platform_config" ADD COLUMN "signupOtpExpiryMinutes" INTEGER NOT NULL DEFAULT 10;
ALTER TABLE "platform_config" ADD COLUMN "signupOtpResendCooldownSeconds" INTEGER NOT NULL DEFAULT 60;
