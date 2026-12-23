-- CreateTable
CREATE TABLE "otp_rate_limit_attempts" (
    "id" BIGSERIAL NOT NULL,
    "scope" VARCHAR(8) NOT NULL,
    "identifier_hash" CHAR(64) NOT NULL,
    "key_version" SMALLINT NOT NULL,
    "attempted_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "otp_rate_limit_attempts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "otp_rate_limit_attempts_scope_check" CHECK ("scope" IN ('phone', 'ip')),
    CONSTRAINT "otp_rate_limit_attempts_identifier_hash_check" CHECK ("identifier_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "otp_rate_limit_attempts_key_version_check" CHECK ("key_version" > 0)
);

-- CreateIndex
CREATE INDEX "otp_rate_limit_attempts_scope_identifier_hash_attempted_at_idx" ON "otp_rate_limit_attempts"("scope", "identifier_hash", "attempted_at");

-- CreateIndex
CREATE INDEX "otp_rate_limit_attempts_attempted_at_idx" ON "otp_rate_limit_attempts"("attempted_at");
