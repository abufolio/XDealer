-- Extend the rate-limit scope CHECK constraint and column width to support the
-- Telegram challenge creation limiter under a dedicated scope.
ALTER TABLE "otp_rate_limit_attempts"
  ALTER COLUMN "scope" TYPE VARCHAR(32);

ALTER TABLE "otp_rate_limit_attempts"
  DROP CONSTRAINT "otp_rate_limit_attempts_scope_check";

ALTER TABLE "otp_rate_limit_attempts"
  ADD CONSTRAINT "otp_rate_limit_attempts_scope_check"
  CHECK ("scope" IN ('phone', 'ip', 'telegram_challenge_phone'));