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
  isRecord,
  parseBigIntColumn,
  parseDateColumn,
  parseNullableDateColumn,
  parseNullableString,
  parseString,
  type TelegramDbClient,
} from './telegram-repository.shared.js';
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
  | { readonly applied: true; readonly chat: TelegramChatRow }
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

function validateLocale(value: unknown): TelegramLocale {
  if (value !== 'uz-Latn' && value !== 'ru') {
    throw new TelegramRepositoryValidationError('TELEGRAM_LANGUAGE_INVALID');
  }
  return value;
}

function validateSourceUpdateId(value: unknown): bigint {
  if (typeof value === 'bigint') {
    if (value <= 0n || value > 9223372036854775807n) {
      throw new TelegramRepositoryValidationError('TELEGRAM_UPDATE_ID_INVALID');
    }
    return value;
  }
  return BigInt(assertSafePositiveInteger(value, 'UPDATE_ID'));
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
   * Apply a language callback with a stale-update guard.
   *
   * The chat row is locked FOR UPDATE, then the source inbox row is checked.
   * If a newer processed language callback for this chat exists by
   * (received_at, update_id), the older delayed retry does not overwrite the
   * newer language choice. received_at is the primary ordering key; update_id
   * is only a tie-breaker, so this does not assume update_id is permanently
   * monotonic. The guard depends on the processed inbox row still being
   * retained (30-day retention). A complete guarantee independent of inbox
   * retention would need a dedicated chat ordering field and a future
   * migration; none is created here.
   */
  async applyLanguagePreference(
    identity: TelegramPrivateChatIdentity | unknown,
    language: TelegramLocale | unknown,
    sourceUpdateId: number | bigint,
    tx?: Prisma.TransactionClient,
  ): Promise<TelegramLanguageApplyResult> {
    const { chatId, userId } = validatePrivateIdentity(identity);
    const locale = validateLocale(language);
    const sourceId = validateSourceUpdateId(sourceUpdateId);
    if (tx !== undefined) {
      return this.applyLanguagePreferenceInTransaction(tx, chatId, userId, locale, sourceId);
    }
    return this.transaction((innerTx) =>
      this.applyLanguagePreferenceInTransaction(innerTx, chatId, userId, locale, sourceId),
    );
  }

  private async applyLanguagePreferenceInTransaction(
    tx: Prisma.TransactionClient,
    chatId: bigint,
    userId: bigint,
    language: TelegramLocale,
    sourceUpdateId: bigint,
  ): Promise<TelegramLanguageApplyResult> {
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

    const sourceRows = await tx.$queryRaw<
      { update_id: unknown; telegram_chat_id: unknown; event_type: unknown; received_at: unknown }[]
    >(Prisma.sql`
      SELECT "update_id", "telegram_chat_id", "event_type", "received_at"
      FROM "telegram_webhook_updates"
      WHERE "update_id" = ${sourceUpdateId}::bigint
    `);
    if (sourceRows.length !== 1) {
      throw new TelegramRepositoryValidationError('TELEGRAM_LANGUAGE_SOURCE_INVALID');
    }
    const source = sourceRows[0] as {
      update_id: unknown;
      telegram_chat_id: unknown;
      event_type: unknown;
      received_at: unknown;
    };
    if (
      parseString(source.event_type) !== 'callback.language' ||
      parseBigIntColumn(source.telegram_chat_id) !== chatId
    ) {
      throw new TelegramRepositoryValidationError('TELEGRAM_LANGUAGE_SOURCE_INVALID');
    }
    const sourceReceivedAt = parseDateColumn(source.received_at);

    const newer = await tx.$queryRaw<{ update_id: unknown }[]>(Prisma.sql`
      SELECT "update_id"
      FROM "telegram_webhook_updates"
      WHERE "telegram_chat_id" = ${chatId}::bigint
        AND "event_type" = 'callback.language'
        AND "status" = 'processed'
        AND "update_id" <> ${sourceUpdateId}::bigint
        AND (
          "received_at" > ${sourceReceivedAt}::timestamptz
          OR ("received_at" = ${sourceReceivedAt}::timestamptz AND "update_id" > ${sourceUpdateId}::bigint)
        )
      LIMIT 1
    `);
    if (newer.length > 0) {
      return { applied: false, reason: 'stale_update', chat: current };
    }

    const updated = await tx.$queryRaw<RawChatRow[]>(Prisma.sql`
      UPDATE "telegram_chats"
      SET "language" = ${language},
          "last_interaction_at" = GREATEST("last_interaction_at", clock_timestamp())
      WHERE "telegram_chat_id" = ${chatId}::bigint
        AND "telegram_user_id" = ${userId}::bigint
      RETURNING ${CHAT_RETURNING_COLUMNS}
    `);
    if (updated.length !== 1) {
      throw new TelegramIdentityConflictError();
    }
    return { applied: true, chat: mapChatRow(updated[0] as RawChatRow) };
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
