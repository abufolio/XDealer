import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';

import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  TELEGRAM_DIRECT_IGNORED_REASONS,
  TELEGRAM_INBOX_MAX_ATTEMPTS,
  TELEGRAM_LEASE_SECONDS,
  TELEGRAM_WORKER_IGNORED_REASONS,
  TelegramLeaseLostError,
  TelegramRepositoryValidationError,
  clearTelegramCompletionBinding,
  registerTelegramCompletionBinding,
  assertBatchSize,
  assertChallengeHash,
  assertDelaySeconds,
  assertPositiveBigInt,
  assertSafeErrorCode,
  assertSafePositiveInteger,
  assertUuid,
  assertWorkerId,
  isRecord,
  parseBigIntColumn,
  parseDateColumn,
  parseJsonObject,
  parseNullableDateColumn,
  parseNullableString,
  parseNumberColumn,
  parseString,
  type TelegramDbClient,
  type TelegramInboxCompletionSource,
  type TelegramDirectIgnoredReason,
  type TelegramWorkerIgnoredReason,
} from './telegram-repository.shared.js';
import { TELEGRAM_SCHEMA_VERSION } from './telegram.types.js';
import type { TelegramIgnoredReason, TelegramLocale, TelegramNormalizedEvent } from './telegram.types.js';

export interface TelegramInboxRow {
  readonly id: string;
  readonly updateId: bigint;
  readonly updateType: string;
  readonly schemaVersion: number;
  readonly eventType: string | null;
  readonly reasonCode: string | null;
  readonly telegramUserId: bigint | null;
  readonly telegramChatId: bigint | null;
  readonly callbackQueryId: string | null;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly status: 'received' | 'processing' | 'processed' | 'ignored' | 'failed';
  readonly attemptCount: number;
  readonly nextAttemptAt: Date | null;
  readonly leaseOwner: string | null;
  readonly leaseExpiresAt: Date | null;
  readonly fencingToken: bigint;
  readonly receivedAt: Date;
  readonly processingStartedAt: Date | null;
  readonly terminalAt: Date | null;
  readonly lastErrorCode: string | null;
}

export interface TelegramInboxAcceptResult {
  readonly accepted: boolean;
  readonly row: TelegramInboxRow;
}

export interface TelegramAcceptIgnoredInput {
  readonly updateId: number | null;
  readonly reason: TelegramIgnoredReason;
}

export type { TelegramInboxCompletionSource } from './telegram-repository.shared.js';
export interface TelegramLeaseFence {
  readonly id: string;
  readonly leaseOwner: string;
  readonly fencingToken: bigint;
}

export interface TelegramRetryInput extends TelegramLeaseFence {
  readonly delaySeconds: number;
  readonly errorCode: string;
}

export interface TelegramFailureInput extends TelegramLeaseFence {
  readonly errorCode: string;
}

export interface TelegramIgnoreInput extends TelegramLeaseFence {
  readonly reasonCode: TelegramWorkerIgnoredReason;
}

type RawInboxRow = {
  id: unknown;
  update_id: unknown;
  update_type: unknown;
  schema_version: unknown;
  event_type: unknown;
  reason_code: unknown;
  telegram_user_id: unknown;
  telegram_chat_id: unknown;
  callback_query_id: unknown;
  payload: unknown;
  status: unknown;
  attempt_count: unknown;
  next_attempt_at: unknown;
  lease_owner: unknown;
  lease_expires_at: unknown;
  fencing_token: unknown;
  received_at: unknown;
  processing_started_at: unknown;
  terminal_at: unknown;
  last_error_code: unknown;
};

type ProjectedAcceptedEvent = {
  readonly updateId: number;
  readonly updateType: 'message' | 'callback_query';
  readonly schemaVersion: typeof TELEGRAM_SCHEMA_VERSION;
  readonly eventType: 'command.start' | 'command.help' | 'command.settings' | 'command.start.link' | 'callback.language';
  readonly telegramUserId: number;
  readonly chatId: number;
  readonly callbackQueryId: string | null;
  readonly payload: Readonly<Record<string, unknown>>;
};

const INBOX_RETURNING_COLUMNS = Prisma.raw(
  '"id", "update_id", "update_type", "schema_version", "event_type", "reason_code", ' +
    '"telegram_user_id", "telegram_chat_id", "callback_query_id", "payload", "status", ' +
    '"attempt_count", "next_attempt_at", "lease_owner", "lease_expires_at", "fencing_token", ' +
    '"received_at", "processing_started_at", "terminal_at", "last_error_code"',
);

const COMMAND_EVENT_TYPES = new Set(['command.start', 'command.help', 'command.settings']);

function mapInboxRow(raw: RawInboxRow): TelegramInboxRow {
  const id = parseString(raw.id);
  assertUuid(id, 'INBOX_ID');
  const status = parseString(raw.status);
  if (
    status !== 'received' &&
    status !== 'processing' &&
    status !== 'processed' &&
    status !== 'ignored' &&
    status !== 'failed'
  ) {
    throw new Error('Unexpected Telegram inbox status from PostgreSQL.');
  }
  return {
    id,
    updateId: parseBigIntColumn(raw.update_id),
    updateType: parseString(raw.update_type),
    schemaVersion: parseNumberColumn(raw.schema_version),
    eventType: parseNullableString(raw.event_type),
    reasonCode: parseNullableString(raw.reason_code),
    telegramUserId: raw.telegram_user_id === null ? null : parseBigIntColumn(raw.telegram_user_id),
    telegramChatId: raw.telegram_chat_id === null ? null : parseBigIntColumn(raw.telegram_chat_id),
    callbackQueryId: parseNullableString(raw.callback_query_id),
    payload: parseJsonObject(raw.payload),
    status,
    attemptCount: parseNumberColumn(raw.attempt_count),
    nextAttemptAt: parseNullableDateColumn(raw.next_attempt_at),
    leaseOwner: parseNullableString(raw.lease_owner),
    leaseExpiresAt: parseNullableDateColumn(raw.lease_expires_at),
    fencingToken: parseBigIntColumn(raw.fencing_token),
    receivedAt: parseDateColumn(raw.received_at),
    processingStartedAt: parseNullableDateColumn(raw.processing_started_at),
    terminalAt: parseNullableDateColumn(raw.terminal_at),
    lastErrorCode: parseNullableString(raw.last_error_code),
  };
}

function projectAcceptedEvent(input: unknown): ProjectedAcceptedEvent {
  if (!isRecord(input)) {
    throw new TelegramRepositoryValidationError('TELEGRAM_EVENT_INVALID');
  }
  if (input.schemaVersion !== TELEGRAM_SCHEMA_VERSION) {
    throw new TelegramRepositoryValidationError('TELEGRAM_SCHEMA_VERSION_INVALID');
  }
  const updateId = assertSafePositiveInteger(input.updateId, 'UPDATE_ID');
  const telegramUserId = assertSafePositiveInteger(input.telegramUserId, 'TELEGRAM_USER_ID');
  const chatId = assertSafePositiveInteger(input.chatId, 'TELEGRAM_CHAT_ID');
  if (chatId !== telegramUserId) {
    throw new TelegramRepositoryValidationError('TELEGRAM_PRIVATE_CHAT_IDENTITY_INVALID');
  }
  const eventType = input.eventType;
  if (
    typeof eventType !== 'string' ||
    ![
      'command.start',
      'command.help',
      'command.settings',
      'command.start.link',
      'callback.language',
    ].includes(eventType)
  ) {
    throw new TelegramRepositoryValidationError('TELEGRAM_EVENT_TYPE_INVALID');
  }
  const payload = input.payload;
  if (!isRecord(payload)) {
    throw new TelegramRepositoryValidationError('TELEGRAM_EVENT_PAYLOAD_INVALID');
  }

  if (COMMAND_EVENT_TYPES.has(eventType)) {
    if (input.updateType !== 'message' || payload.kind !== 'command') {
      throw new TelegramRepositoryValidationError('TELEGRAM_EVENT_SHAPE_INVALID');
    }
    const command = eventType.slice('command.'.length);
    if (payload.command !== command) {
      throw new TelegramRepositoryValidationError('TELEGRAM_EVENT_PAYLOAD_INVALID');
    }
    return {
      updateId,
      updateType: 'message',
      schemaVersion: TELEGRAM_SCHEMA_VERSION,
      eventType: eventType as 'command.start' | 'command.help' | 'command.settings',
      telegramUserId,
      chatId,
      callbackQueryId: null,
      payload: Object.freeze({ kind: 'command', command }),
    };
  }

  if (eventType === 'command.start.link') {
    if (input.updateType !== 'message' || payload.kind !== 'start_link') {
      throw new TelegramRepositoryValidationError('TELEGRAM_EVENT_SHAPE_INVALID');
    }
    const challengeTokenHash = assertChallengeHash(payload.challengeTokenHash);
    return {
      updateId,
      updateType: 'message',
      schemaVersion: TELEGRAM_SCHEMA_VERSION,
      eventType,
      telegramUserId,
      chatId,
      callbackQueryId: null,
      payload: Object.freeze({
        kind: 'start_link',
        challenge_token_hash: challengeTokenHash,
      }),
    };
  }

  if (input.updateType !== 'callback_query' || payload.kind !== 'language_callback') {
    throw new TelegramRepositoryValidationError('TELEGRAM_EVENT_SHAPE_INVALID');
  }
  const language = payload.language;
  if (language !== 'uz-Latn' && language !== 'ru') {
    throw new TelegramRepositoryValidationError('TELEGRAM_EVENT_PAYLOAD_INVALID');
  }
  const callbackQueryId = payload.callbackQueryId;
  if (
    typeof callbackQueryId !== 'string' ||
    callbackQueryId.length < 1 ||
    callbackQueryId.length > 256 ||
    callbackQueryId.includes('\u0000')
  ) {
    throw new TelegramRepositoryValidationError('TELEGRAM_CALLBACK_QUERY_ID_INVALID');
  }
  return {
    updateId,
    updateType: 'callback_query',
    schemaVersion: TELEGRAM_SCHEMA_VERSION,
    eventType: 'callback.language',
    telegramUserId,
    chatId,
    callbackQueryId,
    payload: Object.freeze({
      kind: 'language_callback',
      language,
    }),
  };
}

function validateFence(fence: TelegramLeaseFence): TelegramLeaseFence {
  if (!isRecord(fence)) {
    throw new TelegramRepositoryValidationError('TELEGRAM_LEASE_FENCE_INVALID');
  }
  return {
    id: assertUuid(fence.id, 'INBOX_ID'),
    leaseOwner: assertWorkerId(fence.leaseOwner),
    fencingToken: assertPositiveBigInt(fence.fencingToken, 'FENCING_TOKEN'),
  };
}

/**
 * Durable normalized inbox persistence for Phase 1B.
 *
 * All conditional lifecycle statements use database-authoritative timestamps
 * (`clock_timestamp()`), exact lease/fencing predicates, and caller-owned
 * READ COMMITTED transactions where required. No method holds a transaction
 * across network work.
 */
@Injectable()
export class TelegramInboxRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private client(tx?: Prisma.TransactionClient): TelegramDbClient {
    return tx ?? this.prisma;
  }

  transaction<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((tx) => operation(tx), {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 5000,
      timeout: 25000,
    });
  }

  private async acceptWithProjection(
    rawInsert: () => Promise<RawInboxRow[]>,
    updateId: bigint,
    client: TelegramDbClient,
  ): Promise<TelegramInboxAcceptResult> {
    const inserted = await rawInsert();
    if (inserted.length === 1) {
      return { accepted: true, row: mapInboxRow(inserted[0] as RawInboxRow) };
    }
    // READ COMMITTED starts a fresh snapshot for this statement. If a
    // concurrent insert conflicted, ON CONFLICT waited for it to commit and
    // the existing row is now visible here.
    const existing = await client.$queryRaw<RawInboxRow[]>(Prisma.sql`
      SELECT ${INBOX_RETURNING_COLUMNS}
      FROM "telegram_webhook_updates"
      WHERE "update_id" = ${updateId}::bigint
    `);
    if (existing.length !== 1) {
      throw new Error('Telegram inbox duplicate row was not visible after conflict.');
    }
    return { accepted: false, row: mapInboxRow(existing[0] as RawInboxRow) };
  }

  async acceptUpdate(
    event: TelegramNormalizedEvent | unknown,
    tx?: Prisma.TransactionClient,
  ): Promise<TelegramInboxAcceptResult> {
    const projected = projectAcceptedEvent(event);
    const id = randomUUID();
    const payloadJson = JSON.stringify(projected.payload);
    const client = this.client(tx);
    const updateId = BigInt(projected.updateId);
    return this.acceptWithProjection(
      () =>
        client.$queryRaw<RawInboxRow[]>(Prisma.sql`
          WITH accepted AS (
            SELECT clock_timestamp() AS at
          )
          INSERT INTO "telegram_webhook_updates" (
            "id", "update_id", "update_type", "schema_version", "event_type", "reason_code",
            "telegram_user_id", "telegram_chat_id", "callback_query_id", "payload",
            "status", "attempt_count", "fencing_token", "received_at", "terminal_at"
          )
          SELECT
            ${id}::uuid,
            ${updateId}::bigint,
            ${projected.updateType},
            ${projected.schemaVersion}::integer,
            ${projected.eventType},
            NULL,
            ${BigInt(projected.telegramUserId)}::bigint,
            ${BigInt(projected.chatId)}::bigint,
            ${projected.callbackQueryId},
            ${payloadJson}::jsonb,
            'received',
            0,
            0,
            accepted.at,
            NULL
          FROM accepted
          ON CONFLICT ("update_id") DO NOTHING
          RETURNING ${INBOX_RETURNING_COLUMNS}
        `),
      updateId,
      client,
    );
  }

  async acceptIgnoredUpdate(
    input: TelegramAcceptIgnoredInput | unknown,
    tx?: Prisma.TransactionClient,
  ): Promise<TelegramInboxAcceptResult> {
    if (!isRecord(input)) {
      throw new TelegramRepositoryValidationError('TELEGRAM_IGNORED_INPUT_INVALID');
    }
    const updateId = assertSafePositiveInteger(input.updateId, 'UPDATE_ID');
    const reason = input.reason;
    if (
      typeof reason !== 'string' ||
      !(TELEGRAM_DIRECT_IGNORED_REASONS as readonly string[]).includes(reason)
    ) {
      throw new TelegramRepositoryValidationError('TELEGRAM_IGNORED_REASON_INVALID');
    }
    const id = randomUUID();
    const client = this.client(tx);
    const bigUpdateId = BigInt(updateId);
    return this.acceptWithProjection(
      () =>
        client.$queryRaw<RawInboxRow[]>(Prisma.sql`
          WITH accepted AS (
            SELECT clock_timestamp() AS at
          )
          INSERT INTO "telegram_webhook_updates" (
            "id", "update_id", "update_type", "schema_version", "event_type", "reason_code",
            "telegram_user_id", "telegram_chat_id", "callback_query_id", "payload",
            "status", "attempt_count", "fencing_token", "received_at", "terminal_at"
          )
          SELECT
            ${id}::uuid,
            ${bigUpdateId}::bigint,
            'unknown',
            ${TELEGRAM_SCHEMA_VERSION}::integer,
            NULL,
            ${reason as TelegramDirectIgnoredReason},
            NULL,
            NULL,
            NULL,
            '{}'::jsonb,
            'ignored',
            0,
            0,
            accepted.at,
            accepted.at
          FROM accepted
          ON CONFLICT ("update_id") DO NOTHING
          RETURNING ${INBOX_RETURNING_COLUMNS}
        `),
      bigUpdateId,
      client,
    );
  }

  async findById(
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<TelegramInboxRow | null> {
    const validId = assertUuid(id, 'INBOX_ID');
    const rows = await this.client(tx).$queryRaw<RawInboxRow[]>(Prisma.sql`
      SELECT ${INBOX_RETURNING_COLUMNS}
      FROM "telegram_webhook_updates"
      WHERE "id" = ${validId}::uuid
    `);
    return rows.length === 0 ? null : mapInboxRow(rows[0] as RawInboxRow);
  }

  async claimNext(
    leaseOwner: string,
    tx?: Prisma.TransactionClient,
  ): Promise<TelegramInboxRow | null> {
    const owner = assertWorkerId(leaseOwner);
    const rows = await this.client(tx).$queryRaw<RawInboxRow[]>(Prisma.sql`
      WITH candidate AS (
        SELECT "id"
        FROM "telegram_webhook_updates"
        WHERE "status" = 'received'
          AND "attempt_count" < ${TELEGRAM_INBOX_MAX_ATTEMPTS}::integer
          AND COALESCE("next_attempt_at", "received_at") <= clock_timestamp()
        ORDER BY COALESCE("next_attempt_at", "received_at"), "id"
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      )
      UPDATE "telegram_webhook_updates" u
      SET "status" = 'processing',
          "attempt_count" = u."attempt_count" + 1,
          "fencing_token" = u."fencing_token" + 1,
          "lease_owner" = ${owner},
          "lease_expires_at" = clock_timestamp() + make_interval(secs => ${TELEGRAM_LEASE_SECONDS}::double precision),
          "processing_started_at" = COALESCE(u."processing_started_at", clock_timestamp()),
          "next_attempt_at" = NULL,
          "last_error_code" = NULL
      FROM candidate
      WHERE u."id" = candidate."id"
        AND u."status" = 'received'
        AND u."attempt_count" < ${TELEGRAM_INBOX_MAX_ATTEMPTS}::integer
      RETURNING u.*
    `);
    return rows.length === 0 ? null : mapInboxRow(rows[0] as RawInboxRow);
  }

  async reclaimExpired(
    leaseOwner: string,
    tx?: Prisma.TransactionClient,
  ): Promise<TelegramInboxRow | null> {
    const owner = assertWorkerId(leaseOwner);
    const rows = await this.client(tx).$queryRaw<RawInboxRow[]>(Prisma.sql`
      WITH candidate AS (
        SELECT "id"
        FROM "telegram_webhook_updates"
        WHERE "status" = 'processing'
          AND "lease_expires_at" <= clock_timestamp()
          AND "attempt_count" < ${TELEGRAM_INBOX_MAX_ATTEMPTS}::integer
        ORDER BY "lease_expires_at", "received_at", "id"
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      )
      UPDATE "telegram_webhook_updates" u
      SET "status" = 'processing',
          "attempt_count" = u."attempt_count" + 1,
          "fencing_token" = u."fencing_token" + 1,
          "lease_owner" = ${owner},
          "lease_expires_at" = clock_timestamp() + make_interval(secs => ${TELEGRAM_LEASE_SECONDS}::double precision),
          "next_attempt_at" = NULL,
          "last_error_code" = COALESCE(u."last_error_code", 'lease_expired')
      FROM candidate
      WHERE u."id" = candidate."id"
        AND u."status" = 'processing'
        AND u."lease_expires_at" <= clock_timestamp()
        AND u."attempt_count" < ${TELEGRAM_INBOX_MAX_ATTEMPTS}::integer
      RETURNING u.*
    `);
    return rows.length === 0 ? null : mapInboxRow(rows[0] as RawInboxRow);
  }

  async renewLease(
    fence: TelegramLeaseFence,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const valid = validateFence(fence);
    const rows = await this.client(tx).$queryRaw<{ id: unknown }[]>(Prisma.sql`
      UPDATE "telegram_webhook_updates"
      SET "lease_expires_at" = clock_timestamp() + make_interval(secs => ${TELEGRAM_LEASE_SECONDS}::double precision)
      WHERE "id" = ${valid.id}::uuid
        AND "status" = 'processing'
        AND "lease_owner" = ${valid.leaseOwner}
        AND "fencing_token" = ${valid.fencingToken}::bigint
        AND "lease_expires_at" > clock_timestamp()
      RETURNING "id"
    `);
    return rows.length === 1;
  }

  async complete(
    fence: TelegramLeaseFence,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const valid = validateFence(fence);
    const rows = await this.client(tx).$queryRaw<{ id: unknown }[]>(Prisma.sql`
      UPDATE "telegram_webhook_updates"
      SET "status" = 'processed',
          "terminal_at" = clock_timestamp(),
          "lease_owner" = NULL,
          "lease_expires_at" = NULL,
          "next_attempt_at" = NULL,
          "last_error_code" = NULL
      WHERE "id" = ${valid.id}::uuid
        AND "status" = 'processing'
        AND "lease_owner" = ${valid.leaseOwner}
        AND "fencing_token" = ${valid.fencingToken}::bigint
        AND "lease_expires_at" > clock_timestamp()
      RETURNING "id"
    `);
    return rows.length === 1;
  }

  async scheduleRetry(
    input: TelegramRetryInput,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    if (!isRecord(input)) {
      throw new TelegramRepositoryValidationError('TELEGRAM_RETRY_INPUT_INVALID');
    }
    const fence = validateFence(input);
    const delaySeconds = assertDelaySeconds(input.delaySeconds);
    const errorCode = assertSafeErrorCode(input.errorCode);
    const rows = await this.client(tx).$queryRaw<{ id: unknown }[]>(Prisma.sql`
      UPDATE "telegram_webhook_updates"
      SET "status" = 'received',
          "next_attempt_at" = clock_timestamp() + make_interval(secs => ${delaySeconds}::double precision),
          "lease_owner" = NULL,
          "lease_expires_at" = NULL,
          "last_error_code" = ${errorCode}
      WHERE "id" = ${fence.id}::uuid
        AND "status" = 'processing'
        AND "lease_owner" = ${fence.leaseOwner}
        AND "fencing_token" = ${fence.fencingToken}::bigint
        AND "lease_expires_at" > clock_timestamp()
        AND "attempt_count" < ${TELEGRAM_INBOX_MAX_ATTEMPTS}::integer
      RETURNING "id"
    `);
    return rows.length === 1;
  }

  async fail(
    input: TelegramFailureInput,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    if (!isRecord(input)) {
      throw new TelegramRepositoryValidationError('TELEGRAM_FAILURE_INPUT_INVALID');
    }
    const fence = validateFence(input);
    const errorCode = assertSafeErrorCode(input.errorCode);
    const rows = await this.client(tx).$queryRaw<{ id: unknown }[]>(Prisma.sql`
      UPDATE "telegram_webhook_updates"
      SET "status" = 'failed',
          "terminal_at" = clock_timestamp(),
          "lease_owner" = NULL,
          "lease_expires_at" = NULL,
          "next_attempt_at" = NULL,
          "last_error_code" = ${errorCode}
      WHERE "id" = ${fence.id}::uuid
        AND "status" = 'processing'
        AND "lease_owner" = ${fence.leaseOwner}
        AND "fencing_token" = ${fence.fencingToken}::bigint
        AND "lease_expires_at" > clock_timestamp()
      RETURNING "id"
    `);
    return rows.length === 1;
  }

  async ignore(
    input: TelegramIgnoreInput,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    if (!isRecord(input)) {
      throw new TelegramRepositoryValidationError('TELEGRAM_IGNORE_INPUT_INVALID');
    }
    const fence = validateFence(input);
    if (
      typeof input.reasonCode !== 'string' ||
      !(TELEGRAM_WORKER_IGNORED_REASONS as readonly string[]).includes(input.reasonCode)
    ) {
      throw new TelegramRepositoryValidationError('TELEGRAM_IGNORED_REASON_INVALID');
    }
    const rows = await this.client(tx).$queryRaw<{ id: unknown }[]>(Prisma.sql`
      UPDATE "telegram_webhook_updates"
      SET "status" = 'ignored',
          "reason_code" = ${input.reasonCode as TelegramWorkerIgnoredReason},
          "terminal_at" = clock_timestamp(),
          "lease_owner" = NULL,
          "lease_expires_at" = NULL,
          "next_attempt_at" = NULL,
          "last_error_code" = NULL
      WHERE "id" = ${fence.id}::uuid
        AND "status" = 'processing'
        AND "lease_owner" = ${fence.leaseOwner}
        AND "fencing_token" = ${fence.fencingToken}::bigint
        AND "lease_expires_at" > clock_timestamp()
      RETURNING "id"
    `);
    return rows.length === 1;
  }

  /**
   * Safe completion wrapper for a domain mutation and inbox finalization.
   *
   * The source row is locked and verified against the exact fence before the
   * domain mutation runs. The callback receives an immutable snapshot of that
   * same source row, and only this transaction is registered as an active
   * completion binding. A zero-row completion or lease loss throws
   * TelegramLeaseLostError and rolls back the entire transaction, including
   * the domain mutation. The callback must not perform network calls.
   */
  async completeWithDomain<T>(
    fence: TelegramLeaseFence,
    domainMutation: (tx: Prisma.TransactionClient, source: TelegramInboxCompletionSource) => Promise<T>,
  ): Promise<T> {
    const valid = validateFence(fence);
    return this.transaction(async (tx) => {
      const sourceRows = await tx.$queryRaw<RawInboxRow[]>(Prisma.sql`
        SELECT ${INBOX_RETURNING_COLUMNS}
        FROM "telegram_webhook_updates"
        WHERE "id" = ${valid.id}::uuid
          AND "status" = 'processing'
          AND "lease_owner" = ${valid.leaseOwner}
          AND "fencing_token" = ${valid.fencingToken}::bigint
          AND "lease_expires_at" > clock_timestamp()
        FOR UPDATE
      `);
      if (sourceRows.length !== 1) {
        throw new TelegramLeaseLostError();
      }
      const row = mapInboxRow(sourceRows[0] as RawInboxRow);
      if (row.leaseOwner === null) {
        throw new TelegramLeaseLostError();
      }
      const source: TelegramInboxCompletionSource = Object.freeze({
        id: row.id,
        updateId: row.updateId,
        updateType: row.updateType,
        schemaVersion: row.schemaVersion,
        eventType: row.eventType,
        telegramUserId: row.telegramUserId,
        telegramChatId: row.telegramChatId,
        callbackQueryId: row.callbackQueryId,
        payload: row.payload,
        leaseOwner: row.leaseOwner,
        fencingToken: row.fencingToken,
      });
      registerTelegramCompletionBinding(tx, {
        inboxId: source.id,
        updateId: source.updateId,
        leaseOwner: source.leaseOwner,
        fencingToken: source.fencingToken,
      });
      try {
        const result = await domainMutation(tx, source);
        const completed = await this.complete(fence, tx);
        if (!completed) {
          throw new TelegramLeaseLostError();
        }
        return result;
      } finally {
        clearTelegramCompletionBinding(tx);
      }
    });
  }

  /**
   * Bounded, deterministic exhaustion sweep: expired processing rows and
   * stranded received rows at the attempt cap become failed. Batch max 100.
   */
  async finalizeExhausted(
    batchSize = 100,
    tx?: Prisma.TransactionClient,
  ): Promise<string[]> {
    const limit = assertBatchSize(batchSize);
    const rows = await this.client(tx).$queryRaw<{ id: unknown }[]>(Prisma.sql`
      WITH doomed AS (
        SELECT "id"
        FROM "telegram_webhook_updates"
        WHERE (
            "status" = 'processing'
            AND "lease_expires_at" <= clock_timestamp()
            AND "attempt_count" >= ${TELEGRAM_INBOX_MAX_ATTEMPTS}::integer
          )
          OR (
            "status" = 'received'
            AND "attempt_count" >= ${TELEGRAM_INBOX_MAX_ATTEMPTS}::integer
          )
        ORDER BY COALESCE("next_attempt_at", "received_at"), "id"
        FOR UPDATE SKIP LOCKED
        LIMIT ${limit}::integer
      )
      UPDATE "telegram_webhook_updates" u
      SET "status" = 'failed',
          "terminal_at" = clock_timestamp(),
          "lease_owner" = NULL,
          "lease_expires_at" = NULL,
          "next_attempt_at" = NULL,
          "last_error_code" = COALESCE(
            u."last_error_code",
            CASE WHEN u."status" = 'processing' THEN 'lease_expired' ELSE 'attempts_exhausted' END
          )
      FROM doomed
      WHERE u."id" = doomed."id"
      RETURNING u."id"
    `);
    return rows.map((row) => parseString(row.id));
  }

  /**
   * Bounded cleanup of terminal rows older than the approved 30-day retention.
   * Active received/processing rows can never match this statement.
   */
  async cleanupTerminal(
    batchSize = 100,
    tx?: Prisma.TransactionClient,
  ): Promise<string[]> {
    const limit = assertBatchSize(batchSize);
    const rows = await this.client(tx).$queryRaw<{ id: unknown }[]>(Prisma.sql`
      WITH doomed AS (
        SELECT "id"
        FROM "telegram_webhook_updates"
        WHERE "status" IN ('processed', 'ignored', 'failed')
          AND "terminal_at" < clock_timestamp() - interval '30 days'
        ORDER BY "terminal_at", "id"
        FOR UPDATE SKIP LOCKED
        LIMIT ${limit}::integer
      )
      DELETE FROM "telegram_webhook_updates" u
      USING doomed d
      WHERE u."id" = d."id"
      RETURNING u."id"
    `);
    return rows.map((row) => parseString(row.id));
  }
}

export type { TelegramLocale };
