import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';

import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  TelegramIdentityConflictError,
  TelegramRepositoryValidationError,
  assertBatchSize,
  assertSafePositiveInteger,
  assertUuid,
  getTelegramCompletionBinding,
  isRecord,
  parseBigIntColumn,
  parseDateColumn,
  parseNullableDateColumn,
  parseNullableString,
  parseJsonObject,
  parseNumberColumn,
  parseString,
  type TelegramDbClient,
  type TelegramInboxCompletionSource,
} from './telegram-repository.shared.js';
import { TELEGRAM_SCHEMA_VERSION } from './telegram.types.js';
import type { TelegramLocale } from './telegram.types.js';

export interface TelegramPrivateChatIdentity {
  readonly telegramChatId: number;
  readonly telegramUserId: number;
}

export interface TelegramChatRow {
  readonly id: string;
  readonly userId: string | null;
  readonly telegramChatId: bigint;
  readonly telegramUserId: bigint;
  readonly language: TelegramLocale | null;
  readonly botStartedAt: Date | null;
  readonly botBlockedAt: Date | null;
  readonly notificationsEnabled: boolean;
  readonly lastInteractionAt: Date;
  readonly unlinkedAt: Date | null;
  readonly createdAt: Date;
}

export type TelegramLanguageApplyResult =
  | {
      readonly applied: true;
      readonly chat: TelegramChatRow;
      readonly changed: boolean;
      readonly previousLanguage: TelegramLocale | null;
    }
  | { readonly applied: false; readonly reason: 'stale_update'; readonly chat: TelegramChatRow };

type RawChatRow = {
  id: unknown;
  user_id: unknown;
  telegram_chat_id: unknown;
  telegram_user_id: unknown;
  language: unknown;
  bot_started_at: unknown;
  bot_blocked_at: unknown;
  notifications_enabled: unknown;
  last_interaction_at: unknown;
  unlinked_at: unknown;
  created_at: unknown;
};

const CHAT_RETURNING_COLUMNS = Prisma.raw(
  '"id", "user_id", "telegram_chat_id", "telegram_user_id", "language", ' +
    '"bot_started_at", "bot_blocked_at", "notifications_enabled", ' +
    '"last_interaction_at", "unlinked_at", "created_at"',
);

type RawInboxLanguageSource = {
  id: unknown;
  update_id: unknown;
  update_type: unknown;
  schema_version: unknown;
  event_type: unknown;
  telegram_user_id: unknown;
  telegram_chat_id: unknown;
  callback_query_id: unknown;
  payload: unknown;
  status: unknown;
  lease_owner: unknown;
  fencing_token: unknown;
};

function mapChatRow(raw: RawChatRow): TelegramChatRow {
  const id = parseString(raw.id);
  assertUuid(id, 'CHAT_ID');
  const language = parseNullableString(raw.language);
  if (language !== null && language !== 'uz-Latn' && language !== 'ru') {
    throw new Error('Unexpected Telegram chat language from PostgreSQL.');
  }
  if (typeof raw.notifications_enabled !== 'boolean') {
    throw new Error('Unexpected Telegram notifications flag from PostgreSQL.');
  }
  return {
    id,
    userId: parseNullableString(raw.user_id),
    telegramChatId: parseBigIntColumn(raw.telegram_chat_id),
    telegramUserId: parseBigIntColumn(raw.telegram_user_id),
    language,
    botStartedAt: parseNullableDateColumn(raw.bot_started_at),
    botBlockedAt: parseNullableDateColumn(raw.bot_blocked_at),
    notificationsEnabled: raw.notifications_enabled,
    lastInteractionAt: parseDateColumn(raw.last_interaction_at),
    unlinkedAt: parseNullableDateColumn(raw.unlinked_at),
    createdAt: parseDateColumn(raw.created_at),
  };
}

function validatePrivateIdentity(input: unknown): {
  readonly chatId: bigint;
  readonly userId: bigint;
} {
  if (!isRecord(input)) {
    throw new TelegramRepositoryValidationError('TELEGRAM_PRIVATE_CHAT_IDENTITY_INVALID');
  }
  const chatId = assertSafePositiveInteger(input.telegramChatId, 'TELEGRAM_CHAT_ID');
  const userId = assertSafePositiveInteger(input.telegramUserId, 'TELEGRAM_USER_ID');
  if (chatId !== userId) {
    throw new TelegramRepositoryValidationError('TELEGRAM_PRIVATE_CHAT_IDENTITY_INVALID');
  }
  return { chatId: BigInt(chatId), userId: BigInt(userId) };
}

function validateCompletionSourceShape(source: unknown): TelegramInboxCompletionSource {
  if (!isRecord(source)) {
    throw new TelegramRepositoryValidationError('TELEGRAM_LANGUAGE_SOURCE_INVALID');
  }
  assertUuid(source.id, 'INBOX_ID');
  const updateId = source.updateId;
  if (typeof updateId !== 'bigint' || updateId <= 0n || updateId > 9223372036854775807n) {
    throw new TelegramRepositoryValidationError('TELEGRAM_LANGUAGE_SOURCE_INVALID');
  }
  const leaseOwner = source.leaseOwner;
  if (typeof leaseOwner !== 'string' || leaseOwner.length === 0) {
    throw new TelegramRepositoryValidationError('TELEGRAM_LANGUAGE_SOURCE_INVALID');
  }
  const fencingToken = source.fencingToken;
  if (typeof fencingToken !== 'bigint' || fencingToken <= 0n) {
    throw new TelegramRepositoryValidationError('TELEGRAM_LANGUAGE_SOURCE_INVALID');
  }
  const payload = source.payload;
  if (!isRecord(payload)) {
    throw new TelegramRepositoryValidationError('TELEGRAM_LANGUAGE_SOURCE_INVALID');
  }
  return source as unknown as TelegramInboxCompletionSource;
}

function languageFromPayload(payload: Readonly<Record<string, unknown>>): TelegramLocale {
  if (payload.kind !== 'language_callback') {
    throw new TelegramRepositoryValidationError('TELEGRAM_LANGUAGE_SOURCE_INVALID');
  }
  const language = payload.language;
  if (language !== 'uz-Latn' && language !== 'ru') {
    throw new TelegramRepositoryValidationError('TELEGRAM_LANGUAGE_SOURCE_INVALID');
  }
  return language;
}

/**
 * Minimal Phase 1B chat persistence.
 *
 * Private chat identity requires telegram_chat_id === telegram_user_id.
 * Existing account ownership, unlink state and notification preferences are
 * never reassigned by these operations. Account linking, unlink handlers and
 * deletion handlers are out of scope.
 */
@Injectable()
export class TelegramChatRepository {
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

  async findByTelegramChatId(
    telegramChatId: number,
    tx?: Prisma.TransactionClient,
  ): Promise<TelegramChatRow | null> {
    const chatId = BigInt(assertSafePositiveInteger(telegramChatId, 'TELEGRAM_CHAT_ID'));
    const rows = await this.client(tx).$queryRaw<RawChatRow[]>(Prisma.sql`
      SELECT ${CHAT_RETURNING_COLUMNS}
      FROM "telegram_chats"
      WHERE "telegram_chat_id" = ${chatId}::bigint
    `);
    return rows.length === 0 ? null : mapChatRow(rows[0] as RawChatRow);
  }

  async ensurePrivateChat(
    identity: TelegramPrivateChatIdentity | unknown,
    tx?: Prisma.TransactionClient,
  ): Promise<TelegramChatRow> {
    const { chatId, userId } = validatePrivateIdentity(identity);
    const client = this.client(tx);
    const id = randomUUID();
    const inserted = await client.$queryRaw<RawChatRow[]>(Prisma.sql`
      INSERT INTO "telegram_chats" (
        "id", "telegram_chat_id", "telegram_user_id", "last_interaction_at", "created_at"
      )
      VALUES (
        ${id}::uuid,
        ${chatId}::bigint,
        ${userId}::bigint,
        clock_timestamp(),
        clock_timestamp()
      )
      ON CONFLICT DO NOTHING
      RETURNING ${CHAT_RETURNING_COLUMNS}
    `);
    if (inserted.length === 1) {
      return mapChatRow(inserted[0] as RawChatRow);
    }

    const byChat = await client.$queryRaw<RawChatRow[]>(Prisma.sql`
      SELECT ${CHAT_RETURNING_COLUMNS}
      FROM "telegram_chats"
      WHERE "telegram_chat_id" = ${chatId}::bigint
    `);
    if (byChat.length === 1) {
      const existing = mapChatRow(byChat[0] as RawChatRow);
      if (existing.telegramUserId !== userId) {
        throw new TelegramIdentityConflictError();
      }
      return existing;
    }

    const byUser = await client.$queryRaw<RawChatRow[]>(Prisma.sql`
      SELECT ${CHAT_RETURNING_COLUMNS}
      FROM "telegram_chats"
      WHERE "telegram_user_id" = ${userId}::bigint
    `);
    if (byUser.length === 1) {
      throw new TelegramIdentityConflictError();
    }
    throw new Error('Telegram chat upsert conflict row was not visible.');
  }

  async recordInteraction(
    identity: TelegramPrivateChatIdentity | unknown,
    tx?: Prisma.TransactionClient,
  ): Promise<TelegramChatRow> {
    const { chatId, userId } = validatePrivateIdentity(identity);
    const client = this.client(tx);
    await this.ensurePrivateChat(identity, tx);
    const rows = await client.$queryRaw<RawChatRow[]>(Prisma.sql`
      UPDATE "telegram_chats"
      SET "last_interaction_at" = GREATEST("last_interaction_at", clock_timestamp())
      WHERE "telegram_chat_id" = ${chatId}::bigint
        AND "telegram_user_id" = ${userId}::bigint
      RETURNING ${CHAT_RETURNING_COLUMNS}
    `);
    if (rows.length !== 1) {
      throw new TelegramIdentityConflictError();
    }
    return mapChatRow(rows[0] as RawChatRow);
  }

  async recordBotStart(
    identity: TelegramPrivateChatIdentity | unknown,
    tx?: Prisma.TransactionClient,
  ): Promise<TelegramChatRow> {
    const { chatId, userId } = validatePrivateIdentity(identity);
    const client = this.client(tx);
    await this.ensurePrivateChat(identity, tx);
    const rows = await client.$queryRaw<RawChatRow[]>(Prisma.sql`
      UPDATE "telegram_chats"
      SET "bot_started_at" = COALESCE(
            "bot_started_at",
            LEAST(clock_timestamp(), COALESCE("bot_blocked_at", clock_timestamp()))
          ),
          "last_interaction_at" = GREATEST("last_interaction_at", clock_timestamp())
      WHERE "telegram_chat_id" = ${chatId}::bigint
        AND "telegram_user_id" = ${userId}::bigint
      RETURNING ${CHAT_RETURNING_COLUMNS}
    `);
    if (rows.length !== 1) {
      throw new TelegramIdentityConflictError();
    }
    return mapChatRow(rows[0] as RawChatRow);
  }

  async recordBotStartWithFirstStart(
    identity: TelegramPrivateChatIdentity | unknown,
    tx: Prisma.TransactionClient,
  ): Promise<{ readonly chat: TelegramChatRow; readonly firstStart: boolean }> {
    const { chatId, userId } = validatePrivateIdentity(identity);
    if (typeof tx !== 'object' || tx === null) {
      throw new TelegramRepositoryValidationError('TELEGRAM_BOT_START_COMPLETION_REQUIRED');
    }
    await this.ensurePrivateChat(identity, tx);
    const locked = await tx.$queryRaw<RawChatRow[]>(Prisma.sql`
      SELECT ${CHAT_RETURNING_COLUMNS}
      FROM "telegram_chats"
      WHERE "telegram_chat_id" = ${chatId}::bigint
        AND "telegram_user_id" = ${userId}::bigint
      FOR UPDATE
    `);
    if (locked.length !== 1) {
      throw new TelegramIdentityConflictError();
    }
    const firstStart = mapChatRow(locked[0] as RawChatRow).botStartedAt === null;
    const rows = await tx.$queryRaw<RawChatRow[]>(Prisma.sql`
      UPDATE "telegram_chats"
      SET "bot_started_at" = COALESCE(
            "bot_started_at",
            LEAST(clock_timestamp(), COALESCE("bot_blocked_at", clock_timestamp()))
          ),
          "last_interaction_at" = GREATEST("last_interaction_at", clock_timestamp())
      WHERE "telegram_chat_id" = ${chatId}::bigint
        AND "telegram_user_id" = ${userId}::bigint
      RETURNING ${CHAT_RETURNING_COLUMNS}
    `);
    if (rows.length !== 1) {
      throw new TelegramIdentityConflictError();
    }
    return { chat: mapChatRow(rows[0] as RawChatRow), firstStart };
  }

  async setBotBlocked(
    identity: TelegramPrivateChatIdentity | unknown,
    blocked: boolean,
    tx?: Prisma.TransactionClient,
  ): Promise<TelegramChatRow> {
    if (typeof blocked !== 'boolean') {
      throw new TelegramRepositoryValidationError('TELEGRAM_BLOCKED_STATE_INVALID');
    }
    const { chatId, userId } = validatePrivateIdentity(identity);
    const client = this.client(tx);
    await this.ensurePrivateChat(identity, tx);
    const rows = blocked
      ? await client.$queryRaw<RawChatRow[]>(Prisma.sql`
          UPDATE "telegram_chats"
          SET "bot_blocked_at" = COALESCE(
            "bot_blocked_at",
            GREATEST(clock_timestamp(), COALESCE("bot_started_at", clock_timestamp()))
          )
          WHERE "telegram_chat_id" = ${chatId}::bigint
            AND "telegram_user_id" = ${userId}::bigint
          RETURNING ${CHAT_RETURNING_COLUMNS}
        `)
      : await client.$queryRaw<RawChatRow[]>(Prisma.sql`
          UPDATE "telegram_chats"
          SET "bot_blocked_at" = NULL
          WHERE "telegram_chat_id" = ${chatId}::bigint
            AND "telegram_user_id" = ${userId}::bigint
          RETURNING ${CHAT_RETURNING_COLUMNS}
        `);
    if (rows.length !== 1) {
      throw new TelegramIdentityConflictError();
    }
    return mapChatRow(rows[0] as RawChatRow);
  }

  /**
   * Apply the language stored in a verified inbox language callback.
   *
   * This method is intentionally usable only inside an active
   * completeWithDomain transaction. The source snapshot must match the
   * transaction's registered fence binding and the locked processing inbox
   * row. The language is derived from that verified row, never from caller
   * input. Timestamp ordering runs entirely inside PostgreSQL with native
   * TIMESTAMPTZ microsecond precision, using (received_at, update_id) tuple
   * comparison. received_at is primary; update_id is a deterministic
   * tie-breaker only. The guard depends on retained processed inbox history
   * (30-day retention); see the specification for the residual limitation.
   */
  async applyLanguagePreference(
    identity: TelegramPrivateChatIdentity | unknown,
    source: TelegramInboxCompletionSource | unknown,
    tx: Prisma.TransactionClient,
  ): Promise<TelegramLanguageApplyResult> {
    const { chatId, userId } = validatePrivateIdentity(identity);
    const verifiedSource = validateCompletionSourceShape(source);
    if (typeof tx !== 'object' || tx === null) {
      throw new TelegramRepositoryValidationError('TELEGRAM_LANGUAGE_COMPLETION_REQUIRED');
    }
    const binding = getTelegramCompletionBinding(tx);
    if (
      binding === undefined ||
      binding.inboxId !== verifiedSource.id ||
      binding.updateId !== verifiedSource.updateId ||
      binding.leaseOwner !== verifiedSource.leaseOwner ||
      binding.fencingToken !== verifiedSource.fencingToken
    ) {
      throw new TelegramRepositoryValidationError('TELEGRAM_LANGUAGE_COMPLETION_REQUIRED');
    }

    const sourceRows = await tx.$queryRaw<RawInboxLanguageSource[]>(Prisma.sql`
      SELECT
        "id", "update_id", "update_type", "schema_version", "event_type",
        "telegram_user_id", "telegram_chat_id", "callback_query_id", "payload",
        "status", "lease_owner", "lease_expires_at", "fencing_token"
      FROM "telegram_webhook_updates"
      WHERE "id" = ${verifiedSource.id}::uuid
        AND "update_id" = ${verifiedSource.updateId}::bigint
        AND "status" = 'processing'
        AND "lease_owner" = ${verifiedSource.leaseOwner}
        AND "fencing_token" = ${verifiedSource.fencingToken}::bigint
        AND "lease_expires_at" > clock_timestamp()
    `);
    if (sourceRows.length !== 1) {
      throw new TelegramRepositoryValidationError('TELEGRAM_LANGUAGE_SOURCE_INVALID');
    }
    const row = sourceRows[0] as RawInboxLanguageSource;
    const rowId = parseString(row.id);
    const rowUpdateId = parseBigIntColumn(row.update_id);
    const rowSchemaVersion = parseNumberColumn(row.schema_version);
    const rowEventType = parseNullableString(row.event_type);
    const rowUpdateType = parseString(row.update_type);
    const rowUserId = row.telegram_user_id === null ? null : parseBigIntColumn(row.telegram_user_id);
    const rowChatId = row.telegram_chat_id === null ? null : parseBigIntColumn(row.telegram_chat_id);
    const rowCallbackQueryId = parseNullableString(row.callback_query_id);
    const rowPayload = parseJsonObject(row.payload);
    const rowStatus = parseString(row.status);
    const rowLeaseOwner = parseNullableString(row.lease_owner);
    const rowFencingToken = parseBigIntColumn(row.fencing_token);
    const payloadLanguage = languageFromPayload(rowPayload);
    const sourcePayloadLanguage = languageFromPayload(verifiedSource.payload);

    if (
      rowId !== verifiedSource.id ||
      rowUpdateId !== verifiedSource.updateId ||
      rowSchemaVersion !== TELEGRAM_SCHEMA_VERSION ||
      verifiedSource.schemaVersion !== rowSchemaVersion ||
      rowUpdateType !== 'callback_query' ||
      verifiedSource.updateType !== rowUpdateType ||
      rowEventType !== 'callback.language' ||
      verifiedSource.eventType !== rowEventType ||
      rowUserId !== chatId ||
      rowChatId !== chatId ||
      verifiedSource.telegramUserId !== rowUserId ||
      verifiedSource.telegramChatId !== rowChatId ||
      rowStatus !== 'processing' ||
      rowLeaseOwner !== verifiedSource.leaseOwner ||
      rowFencingToken !== verifiedSource.fencingToken ||
      rowCallbackQueryId === null ||
      rowCallbackQueryId.length < 1 ||
      rowCallbackQueryId.length > 256 ||
      verifiedSource.callbackQueryId !== rowCallbackQueryId ||
      sourcePayloadLanguage !== payloadLanguage ||
      Object.prototype.hasOwnProperty.call(rowPayload, 'callback_query_id') ||
      Object.prototype.hasOwnProperty.call(verifiedSource.payload, 'callback_query_id')
    ) {
      throw new TelegramRepositoryValidationError('TELEGRAM_LANGUAGE_SOURCE_INVALID');
    }

    await this.ensurePrivateChat(
      { telegramChatId: Number(chatId), telegramUserId: Number(userId) },
      tx,
    );
    const lockedRows = await tx.$queryRaw<RawChatRow[]>(Prisma.sql`
      SELECT ${CHAT_RETURNING_COLUMNS}
      FROM "telegram_chats"
      WHERE "telegram_chat_id" = ${chatId}::bigint
        AND "telegram_user_id" = ${userId}::bigint
      FOR UPDATE
    `);
    if (lockedRows.length !== 1) {
      throw new TelegramIdentityConflictError();
    }
    const current = mapChatRow(lockedRows[0] as RawChatRow);

    // One READ COMMITTED snapshot after locking the chat. A separate age
    // query would let cleanup remove history between the two checks.
    const eligible = await tx.$queryRaw<{ id: unknown }[]>(Prisma.sql`
      SELECT source."id" FROM "telegram_webhook_updates" source
      WHERE source."id" = ${verifiedSource.id}::uuid
        AND source."received_at" > clock_timestamp() - interval '30 days'
        AND NOT EXISTS (
          SELECT 1 FROM "telegram_webhook_updates" newer
          WHERE newer."telegram_chat_id" = ${chatId}::bigint
            AND newer."telegram_user_id" = ${userId}::bigint
            AND newer."event_type" = 'callback.language'
            AND newer."status" = 'processed'
            AND (newer."received_at", newer."update_id") > (source."received_at", source."update_id")
        )
    `);
    if (eligible.length !== 1) {
      return { applied: false, reason: 'stale_update', chat: current };
    }

    const changed = current.language !== payloadLanguage;
    const updated = await tx.$queryRaw<RawChatRow[]>(Prisma.sql`
      UPDATE "telegram_chats"
      SET "language" = ${payloadLanguage},
          "last_interaction_at" = GREATEST("last_interaction_at", clock_timestamp())
      WHERE "telegram_chat_id" = ${chatId}::bigint
        AND "telegram_user_id" = ${userId}::bigint
      RETURNING ${CHAT_RETURNING_COLUMNS}
    `);
    if (updated.length !== 1) {
      throw new TelegramIdentityConflictError();
    }
    return {
      applied: true,
      chat: mapChatRow(updated[0] as RawChatRow),
      changed,
      previousLanguage: current.language,
    };
  }

  /**
   * Bounded cleanup of chats past the approved 30-day retention rules.
   * Active linked chats of non-deleted users are retained.
   */
  async cleanupExpiredChats(
    batchSize = 100,
    tx?: Prisma.TransactionClient,
  ): Promise<string[]> {
    const limit = assertBatchSize(batchSize);
    const rows = await this.client(tx).$queryRaw<{ id: unknown }[]>(Prisma.sql`
      WITH doomed AS (
        SELECT c."id"
        FROM "telegram_chats" c
        LEFT JOIN "users" u ON u."id" = c."user_id"
        WHERE (
            c."unlinked_at" IS NOT NULL
            AND c."unlinked_at" < clock_timestamp() - interval '30 days'
          )
          OR (
            c."user_id" IS NOT NULL
            AND u."deleted_at" IS NOT NULL
            AND u."deleted_at" < clock_timestamp() - interval '30 days'
          )
          OR (
            c."user_id" IS NULL
            AND c."unlinked_at" IS NULL
            AND c."last_interaction_at" < clock_timestamp() - interval '30 days'
          )
        ORDER BY c."id"
        FOR UPDATE OF c SKIP LOCKED
        LIMIT ${limit}::integer
      )
      DELETE FROM "telegram_chats" c
      USING doomed d
      WHERE c."id" = d."id"
      RETURNING c."id"
    `);
    return rows.map((row) => parseString(row.id));
  }
}
