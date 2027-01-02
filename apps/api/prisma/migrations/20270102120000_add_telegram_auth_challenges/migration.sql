-- TG-AUTH-02: add telegram_auth_challenges for primary MVP Telegram authentication.
-- Additive only. No existing table, column, index, constraint or enum change.
-- Authorized by ODR-TGAUTH-05 on 2027-01-02. Database Freeze remains NO-GO
-- for all other schema work.

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE TABLE "telegram_auth_challenges" (
    "id" UUID NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "browser_binding_hash" VARCHAR(64) NOT NULL,
    "telegram_chat_id" BIGINT,
    "telegram_user_id" BIGINT,
    "status" VARCHAR(20) NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "consumed_at" TIMESTAMPTZ,
    "ip_hash" VARCHAR(64),
    "user_agent" VARCHAR(255),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "telegram_auth_challenges_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "telegram_auth_challenges_status_check" CHECK (
        "status" IN ('pending', 'contact_received', 'verified', 'expired', 'failed', 'consumed')
    )
);

CREATE INDEX "telegram_auth_challenges_expires_at_idx"
    ON "telegram_auth_challenges"("expires_at");

CREATE INDEX "telegram_auth_challenges_phone_status_idx"
    ON "telegram_auth_challenges"("phone", "status");

COMMIT;