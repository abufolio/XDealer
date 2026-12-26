-- Telegram Phase 1B.1: add telegram_chats and telegram_webhook_updates.
-- Approved 2026-12-26 (ODT-03, decisions A-F, corrections TG-R01..R08).
-- Additive only. No existing table, column, index, constraint or enum change.
-- Exactly two tables, 31 columns, 15 CHECK constraints, 1 FK, 9 indexes.
-- A lock on the referenced users table is taken for the foreign key
-- (SHARE ROW EXCLUSIVE); bounded lock_timeout limits deployment impact.

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE TABLE "telegram_chats" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "telegram_chat_id" BIGINT NOT NULL,
    "telegram_user_id" BIGINT NOT NULL,
    "language" VARCHAR(8),
    "bot_started_at" TIMESTAMPTZ,
    "bot_blocked_at" TIMESTAMPTZ,
    "notifications_enabled" BOOLEAN NOT NULL DEFAULT false,
    "last_interaction_at" TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    "unlinked_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT "telegram_chats_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "telegram_chats_language_check" CHECK (
        "language" IS NULL OR "language" IN ('uz-Latn', 'ru')
    ),
    CONSTRAINT "telegram_chats_block_timestamp_check" CHECK (
        "bot_blocked_at" IS NULL
        OR "bot_started_at" IS NULL
        OR "bot_blocked_at" >= "bot_started_at"
    ),
    CONSTRAINT "telegram_chats_unlinked_pair_check" CHECK (
        "user_id" IS NULL OR "unlinked_at" IS NULL
    ),
    CONSTRAINT "telegram_chats_user_id_fkey" FOREIGN KEY ("user_id")
        REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "telegram_chats_telegram_chat_id_key"
    ON "telegram_chats"("telegram_chat_id");

CREATE UNIQUE INDEX "telegram_chats_telegram_user_id_key"
    ON "telegram_chats"("telegram_user_id");

CREATE UNIQUE INDEX "telegram_chats_user_id_linked_unique"
    ON "telegram_chats"("user_id") WHERE "user_id" IS NOT NULL;

CREATE INDEX "telegram_chats_unlinked_at_idx"
    ON "telegram_chats"("unlinked_at") WHERE "unlinked_at" IS NOT NULL;

CREATE INDEX "telegram_chats_guest_activity_idx"
    ON "telegram_chats"("last_interaction_at")
    WHERE "user_id" IS NULL AND "unlinked_at" IS NULL;

CREATE TABLE "telegram_webhook_updates" (
    "id" UUID NOT NULL,
    "update_id" BIGINT NOT NULL,
    "update_type" VARCHAR(40) NOT NULL,
    "schema_version" INTEGER NOT NULL,
    "event_type" VARCHAR(80),
    "reason_code" VARCHAR(40),
    "telegram_user_id" BIGINT,
    "telegram_chat_id" BIGINT,
    "callback_query_id" VARCHAR(256),
    "payload" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "status" VARCHAR(20) NOT NULL DEFAULT 'received',
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ,
    "lease_owner" VARCHAR(128),
    "lease_expires_at" TIMESTAMPTZ,
    "fencing_token" BIGINT NOT NULL DEFAULT 0,
    "received_at" TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    "processing_started_at" TIMESTAMPTZ,
    "terminal_at" TIMESTAMPTZ,
    "last_error_code" VARCHAR(80),

    CONSTRAINT "telegram_webhook_updates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "telegram_webhook_updates_update_id_check" CHECK (
        "update_id" > 0
    ),
    CONSTRAINT "telegram_webhook_updates_status_check" CHECK (
        "status" IN ('received', 'processing', 'processed', 'ignored', 'failed')
    ),
    CONSTRAINT "telegram_webhook_updates_schema_version_check" CHECK (
        "schema_version" > 0
    ),
    CONSTRAINT "telegram_webhook_updates_attempt_count_check" CHECK (
        "attempt_count" >= 0
    ),
    CONSTRAINT "telegram_webhook_updates_fencing_token_check" CHECK (
        "fencing_token" >= 0
    ),
    CONSTRAINT "telegram_webhook_updates_identity_check" CHECK (
        "status" = 'ignored'
        OR (
            "event_type" IS NOT NULL
            AND "telegram_user_id" IS NOT NULL
            AND "telegram_chat_id" IS NOT NULL
        )
    ),
    CONSTRAINT "telegram_webhook_updates_reason_code_check" CHECK (
        "reason_code" IS NULL OR "reason_code" IN (
            'unsupported_update_type',
            'unsupported_chat_type',
            'unsupported_message',
            'unsupported_command',
            'unsupported_callback',
            'linking_disabled'
        )
    ),
    CONSTRAINT "telegram_webhook_updates_reason_pair_check" CHECK (
        ("status" = 'ignored') = ("reason_code" IS NOT NULL)
    ),
    CONSTRAINT "telegram_webhook_updates_terminal_pair_check" CHECK (
        ("status" IN ('processed', 'ignored', 'failed')) = ("terminal_at" IS NOT NULL)
    ),
    CONSTRAINT "telegram_webhook_updates_lease_pair_check" CHECK (
        (
            "status" = 'processing'
            AND "lease_owner" IS NOT NULL
            AND "lease_expires_at" IS NOT NULL
        )
        OR (
            "status" <> 'processing'
            AND "lease_owner" IS NULL
            AND "lease_expires_at" IS NULL
        )
    ),
    CONSTRAINT "telegram_webhook_updates_next_attempt_check" CHECK (
        "next_attempt_at" IS NULL OR "status" = 'received'
    ),
    CONSTRAINT "telegram_webhook_updates_payload_object_check" CHECK (
        jsonb_typeof("payload") = 'object'
    )
);

CREATE UNIQUE INDEX "telegram_webhook_updates_update_id_key"
    ON "telegram_webhook_updates"("update_id");

CREATE INDEX "telegram_webhook_updates_received_claim_idx"
    ON "telegram_webhook_updates"(
        (COALESCE("next_attempt_at", "received_at")),
        "id"
    )
    WHERE "status" = 'received';

CREATE INDEX "telegram_webhook_updates_processing_lease_idx"
    ON "telegram_webhook_updates"(
        "lease_expires_at",
        "received_at",
        "id"
    )
    WHERE "status" = 'processing';

CREATE INDEX "telegram_webhook_updates_terminal_cleanup_idx"
    ON "telegram_webhook_updates"("terminal_at", "id")
    WHERE "status" IN ('processed', 'ignored', 'failed');

COMMIT;
