import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { describe, beforeAll, afterAll, beforeEach, it, expect, vi } from 'vitest';

import { classifyWorkerError } from './telegram-failure-classifier.js';
import { TelegramChatRepository } from './telegram-chat.repository.js';
import { TelegramInboxRepository } from './telegram-inbox.repository.js';
import {
  TelegramIdentityConflictError,
  TelegramLeaseLostError,
  TelegramRepositoryValidationError,
} from './telegram-repository.shared.js';

const DATABASE_URL = process.env.DATABASE_URL ?? '';
if (DATABASE_URL.length === 0) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

function makeClient(): PrismaClient {
  const pool = new Pool({ connectionString: DATABASE_URL, max: 4 });
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

type Client = {
  prisma: PrismaClient;
  inbox: TelegramInboxRepository;
  chat: TelegramChatRepository;
};

function makeRepositories(): Client {
  const prisma = makeClient();
  return {
    prisma,
    inbox: new TelegramInboxRepository(prisma as never),
    chat: new TelegramChatRepository(prisma as never),
  };
}

const TS = '2026-12-26T10:00:00.000Z';

function uuid(n: number): string {
  return `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function commandEvent(updateId: number, chatId = 500001, eventType: 'command.start' | 'command.help' | 'command.settings' = 'command.start') {
  return {
    updateId,
    updateType: 'message' as const,
    schemaVersion: 1 as const,
    eventType,
    telegramUserId: chatId,
    chatId,
    payload: { kind: 'command' as const, command: eventType.slice('command.'.length) as 'start' | 'help' | 'settings' },
  };
}

function languageEvent(updateId: number, chatId: number, language: 'uz-Latn' | 'ru', callbackQueryId = `cb-${updateId}`) {
  return {
    updateId,
    updateType: 'callback_query' as const,
    schemaVersion: 1 as const,
    eventType: 'callback.language' as const,
    telegramUserId: chatId,
    chatId,
    payload: { kind: 'language_callback' as const, language, callbackQueryId },
  };
}

function startLinkEvent(updateId: number, chatId: number) {
  return {
    updateId,
    updateType: 'message' as const,
    schemaVersion: 1 as const,
    eventType: 'command.start.link' as const,
    telegramUserId: chatId,
    chatId,
    payload: { kind: 'start_link' as const, challengeTokenHash: 'b'.repeat(64) },
  };
}

describe('Telegram Phase 1B.2 repositories PostgreSQL integration', () => {
  let main: Client;
  let clientA: Client;
  let clientB: Client;
  let clientC: Client;

  beforeAll(() => {
    main = makeRepositories();
    clientA = makeRepositories();
    clientB = makeRepositories();
    clientC = makeRepositories();
  });

  afterAll(async () => {
    await main.prisma.$disconnect();
    await clientA.prisma.$disconnect();
    await clientB.prisma.$disconnect();
    await clientC.prisma.$disconnect();
  });

  beforeEach(async () => {
    await main.prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "telegram_webhook_updates", "telegram_chats", "users" CASCADE',
    );
  });

  async function seedUser(id: string, phone: string, deletedAt: Date | null = null): Promise<void> {
    await main.prisma.$executeRawUnsafe(
      'INSERT INTO "users" ("id","phone","full_name","status","deleted_at","updated_at") VALUES ($1,$2,$3,$4::"UserStatus",$5,$6)',
      id,
      phone,
      'Synthetic User',
      deletedAt === null ? 'active' : 'deleted',
      deletedAt,
      new Date(TS),
    );
  }

  async function claimFor(updateId: number, worker = 'worker-a'): Promise<{ id: string; updateId: bigint; leaseOwner: string; fencingToken: bigint }> {
    const claimed = await main.inbox.claimNext(worker);
    expect(claimed).not.toBeNull();
    expect(claimed?.updateId).toBe(BigInt(updateId));
    const row = claimed as NonNullable<typeof claimed>;
    return { id: row.id, updateId: row.updateId, leaseOwner: row.leaseOwner as string, fencingToken: row.fencingToken };
  }

  async function expireLease(id: string): Promise<void> {
    await main.prisma.$executeRawUnsafe(
      'UPDATE "telegram_webhook_updates" SET "lease_expires_at" = clock_timestamp() - interval \'1 second\' WHERE "id" = $1::uuid',
      id,
    );
  }

  async function seedInboxRaw(overrides: {
    id: string;
    updateId: bigint;
    chatId?: bigint | null;
    status?: string;
    reason?: string | null;
    receivedAt?: Date;
    terminalAt?: Date | null;
    nextAttemptAt?: Date | null;
    leaseOwner?: string | null;
    leaseExpiresAt?: Date | null;
    attemptCount?: number;
    fencingToken?: bigint;
    eventType?: string | null;
    payload?: unknown;
    updateType?: string;
    userId?: bigint | null;
    schemaVersion?: number;
    callbackQueryId?: string | null;
  }): Promise<void> {
    const status = overrides.status ?? 'received';
    const eventType = overrides.eventType === undefined
      ? (status === 'ignored' ? null : 'command.start')
      : overrides.eventType;
    const chatId = overrides.chatId === undefined ? 700001n : overrides.chatId;
    const userId = overrides.userId === undefined ? chatId : overrides.userId;
    await main.prisma.$executeRawUnsafe(
      `INSERT INTO "telegram_webhook_updates" (
        "id","update_id","update_type","schema_version","event_type","reason_code",
        "telegram_user_id","telegram_chat_id","callback_query_id","payload","status",
        "attempt_count","next_attempt_at","lease_owner","lease_expires_at","fencing_token",
        "received_at","processing_started_at","terminal_at","last_error_code"
      ) VALUES (
        $1::uuid,$2::bigint,$3,$4,$5,$6,
        $7::bigint,$8::bigint,$9,$10::jsonb,$11,
        $12,$13,$14,$15,$16::bigint,
        $17,$18,$19,NULL
      )`,
      overrides.id,
      overrides.updateId,
      overrides.updateType ?? 'message',
      overrides.schemaVersion ?? 1,
      eventType,
      overrides.reason ?? null,
      userId,
      chatId,
      overrides.callbackQueryId ?? null,
      JSON.stringify(overrides.payload ?? {}),
      status,
      overrides.attemptCount ?? 0,
      overrides.nextAttemptAt ?? null,
      overrides.leaseOwner ?? null,
      overrides.leaseExpiresAt ?? null,
      overrides.fencingToken ?? 0n,
      overrides.receivedAt ?? new Date(Date.now() - 60_000),
      status === 'processing' ? new Date(TS) : null,
      overrides.terminalAt ?? null,
    );
  }

  async function markProcessing(
    id: string,
    worker = 'worker-a',
    fencingToken = 1n,
  ): Promise<{ id: string; leaseOwner: string; fencingToken: bigint }> {
    await main.prisma.$executeRawUnsafe(
      `UPDATE "telegram_webhook_updates"
       SET "status" = 'processing',
           "attempt_count" = 1,
           "fencing_token" = $2::bigint,
           "lease_owner" = $3,
           "lease_expires_at" = clock_timestamp() + interval '30 seconds',
           "processing_started_at" = COALESCE("processing_started_at", clock_timestamp()),
           "next_attempt_at" = NULL,
           "terminal_at" = NULL,
           "last_error_code" = NULL
       WHERE "id" = $1::uuid`,
      id,
      fencingToken,
      worker,
    );
    return { id, leaseOwner: worker, fencingToken };
  }

  async function languageRowId(updateId: number): Promise<string> {
    const rows = await main.prisma.$queryRawUnsafe<{ id: string }[]>(
      'SELECT "id"::text AS id FROM "telegram_webhook_updates" WHERE "update_id" = $1::bigint',
      BigInt(updateId),
    );
    const row = rows[0];
    if (row === undefined) {
      throw new Error(`Missing inbox row for update ${updateId}`);
    }
    return row.id;
  }

  async function seedProcessingLanguage(
    id: string,
    updateId: bigint,
    chatId: bigint,
    language: 'uz-Latn' | 'ru',
    receivedAt = new Date(),
  ): Promise<{ id: string; leaseOwner: string; fencingToken: bigint }> {
    await seedInboxRaw({
      id,
      updateId,
      chatId,
      status: 'processing',
      eventType: 'callback.language',
      updateType: 'callback_query',
      callbackQueryId: `cb-${updateId}`,
      payload: { kind: 'language_callback', language },
      leaseOwner: 'worker-a',
      leaseExpiresAt: new Date(Date.now() + 60_000),
      attemptCount: 1,
      fencingToken: 1n,
      receivedAt,
    });
    return { id, leaseOwner: 'worker-a', fencingToken: 1n };
  }

  describe('A. Acceptance', () => {
    it('accepts first update with sanitized payload and maps callbackQueryId and challenge hash', async () => {
      const first = await main.inbox.acceptUpdate({
        ...commandEvent(1001, 800001),
        payload: { kind: 'command', command: 'start', rawMessage: 'must not persist', token: 'secret' },
      } as never);
      expect(first.accepted).toBe(true);
      expect(first.row.updateId).toBe(1001n);
      expect(first.row.status).toBe('received');
      expect(first.row.attemptCount).toBe(0);
      expect(first.row.fencingToken).toBe(0n);
      expect(first.row.payload).toEqual({ kind: 'command', command: 'start' });
      expect(JSON.stringify(first.row.payload)).not.toContain('must not persist');
      expect(JSON.stringify(first.row.payload)).not.toContain('secret');

      const callback = await main.inbox.acceptUpdate(languageEvent(1002, 800002, 'ru', 'callback-123'));
      expect(callback.row.callbackQueryId).toBe('callback-123');
      expect(callback.row.payload).toEqual({
        kind: 'language_callback',
        language: 'ru',
      });
      expect(JSON.stringify(callback.row.payload)).not.toContain('callback-123');
      expect(callback.row.payload).not.toHaveProperty('callback_query_id');

      const callbackUz = await main.inbox.acceptUpdate(languageEvent(1004, 800002, 'uz-Latn', 'callback-456'));
      expect(callbackUz.row.callbackQueryId).toBe('callback-456');
      expect(callbackUz.row.payload).toEqual({
        kind: 'language_callback',
        language: 'uz-Latn',
      });
      expect(JSON.stringify(callbackUz.row.payload)).not.toContain('callback-456');

      const link = await main.inbox.acceptUpdate(startLinkEvent(1003, 800003));
      expect(link.row.eventType).toBe('command.start.link');
      expect(link.row.payload).toEqual({ kind: 'start_link', challenge_token_hash: 'b'.repeat(64) });
      expect(JSON.stringify(link.row.payload)).not.toContain('link_');
    });

    it('keeps duplicate acceptance unchanged sequentially and after concurrent acceptance', async () => {
      const event = commandEvent(1010, 800010);
      const first = await clientA.inbox.acceptUpdate(event);
      expect(first.accepted).toBe(true);
      const duplicate = await clientB.inbox.acceptUpdate(commandEvent(1010, 800010, 'command.help'));
      expect(duplicate.accepted).toBe(false);
      expect(duplicate.row.id).toBe(first.row.id);
      expect(duplicate.row.eventType).toBe('command.start');
      expect(duplicate.row.status).toBe('received');
      expect(duplicate.row.attemptCount).toBe(0);
      expect(duplicate.row.fencingToken).toBe(0n);
      expect(duplicate.row.receivedAt.getTime()).toBe(first.row.receivedAt.getTime());

      const parallelEvent = commandEvent(1011, 800011);
      const outcomes = await Promise.all([
        clientA.inbox.acceptUpdate(parallelEvent),
        clientB.inbox.acceptUpdate(parallelEvent),
        clientC.inbox.acceptUpdate(parallelEvent),
      ]);
      expect(outcomes.filter((o) => o.accepted)).toHaveLength(1);
      expect(new Set(outcomes.map((o) => o.row.id)).size).toBe(1);
      const count = await main.prisma.$queryRawUnsafe<{ count: string }[]>(
        'SELECT count(*)::text AS count FROM "telegram_webhook_updates" WHERE "update_id" = 1011',
      );
      expect(count[0]?.count).toBe('1');
    });

    it('never resets a duplicate during processing or after terminal statuses', async () => {
      await main.inbox.acceptUpdate(commandEvent(1020, 800020));
      const claimed = await main.inbox.claimNext('worker-a');
      const processingDuplicate = await main.inbox.acceptUpdate(commandEvent(1020, 800020));
      expect(processingDuplicate.accepted).toBe(false);
      expect(processingDuplicate.row.status).toBe('processing');
      expect(processingDuplicate.row.attemptCount).toBe(1);
      expect(processingDuplicate.row.fencingToken).toBe(1n);

      const fence = { id: claimed!.id, leaseOwner: 'worker-a', fencingToken: claimed!.fencingToken };
      expect(await main.inbox.complete(fence)).toBe(true);
      const processedDuplicate = await main.inbox.acceptUpdate(commandEvent(1020, 800020));
      expect(processedDuplicate.row.status).toBe('processed');
      expect(processedDuplicate.row.attemptCount).toBe(1);
      expect(processedDuplicate.row.fencingToken).toBe(1n);
      expect(processedDuplicate.row.terminalAt).not.toBeNull();

      await main.inbox.acceptIgnoredUpdate({ updateId: 1021, reason: 'unsupported_message' });
      const ignoredDuplicate = await main.inbox.acceptIgnoredUpdate({ updateId: 1021, reason: 'unsupported_command' });
      expect(ignoredDuplicate.accepted).toBe(false);
      expect(ignoredDuplicate.row.status).toBe('ignored');
      expect(ignoredDuplicate.row.reasonCode).toBe('unsupported_message');
      expect(ignoredDuplicate.row.attemptCount).toBe(0);

      await main.inbox.acceptUpdate(commandEvent(1022, 800022));
      const failedRow = await main.inbox.claimNext('worker-a');
      expect(await main.inbox.fail({ id: failedRow!.id, leaseOwner: 'worker-a', fencingToken: failedRow!.fencingToken, errorCode: 'handler_failed' })).toBe(true);
      const failedDuplicate = await main.inbox.acceptUpdate(commandEvent(1022, 800022));
      expect(failedDuplicate.row.status).toBe('failed');
      expect(failedDuplicate.row.lastErrorCode).toBe('handler_failed');
      expect(failedDuplicate.row.terminalAt).not.toBeNull();
    });

    it('accepts direct ignored rows with one timestamp and rejects invalid inputs without writes', async () => {
      const ignored = await main.inbox.acceptIgnoredUpdate({ updateId: 1030, reason: 'unsupported_update_type' });
      expect(ignored.accepted).toBe(true);
      expect(ignored.row.status).toBe('ignored');
      expect(ignored.row.updateType).toBe('unknown');
      expect(ignored.row.eventType).toBeNull();
      expect(ignored.row.reasonCode).toBe('unsupported_update_type');
      expect(ignored.row.telegramUserId).toBeNull();
      expect(ignored.row.telegramChatId).toBeNull();
      expect(ignored.row.callbackQueryId).toBeNull();
      expect(ignored.row.payload).toEqual({});
      expect(ignored.row.terminalAt?.getTime()).toBe(ignored.row.receivedAt.getTime());

      await expect(main.inbox.acceptUpdate({ update_id: 1031, message: {} })).rejects.toBeTruthy();
      await expect(main.inbox.acceptUpdate(commandEvent(0, 800030))).rejects.toBeTruthy();
      await expect(main.inbox.acceptIgnoredUpdate({ updateId: null, reason: 'unsupported_message' })).rejects.toBeTruthy();
      await expect(main.inbox.acceptIgnoredUpdate({ updateId: 1032, reason: 'bad_reason' as never })).rejects.toBeTruthy();
      const count = await main.prisma.$queryRawUnsafe<{ count: string }[]>(
        'SELECT count(*)::text AS count FROM "telegram_webhook_updates"',
      );
      expect(count[0]?.count).toBe('1');
    });

    it('preserves BIGINT precision in returned rows', async () => {
      const hugeUpdateId = 9007199254740993n;
      await seedInboxRaw({ id: uuid(1), updateId: hugeUpdateId, chatId: 9007199254740993n });
      const claimed = await main.inbox.claimNext('worker-bigint');
      expect(claimed?.updateId).toBe(hugeUpdateId);
      expect(claimed?.telegramChatId).toBe(9007199254740993n);
      expect(typeof claimed?.updateId).toBe('bigint');
    });
  });

  describe('B. Claim and recovery', () => {
    it('prevents concurrent workers from claiming the same row', async () => {
      await main.inbox.acceptUpdate(commandEvent(2001, 810001));
      const [a, b] = await Promise.all([
        clientA.inbox.claimNext('worker-a'),
        clientB.inbox.claimNext('worker-b'),
      ]);
      const winners = [a, b].filter((row) => row !== null);
      expect(winners).toHaveLength(1);
      expect(winners[0]?.attemptCount).toBe(1);
      expect(winners[0]?.fencingToken).toBe(1n);
    });

    it('skips a locked row and claims another eligible row', async () => {
      const first = await main.inbox.acceptUpdate(commandEvent(2010, 810010));
      const second = await main.inbox.acceptUpdate(commandEvent(2011, 810011));
      let releaseLock!: () => void;
      let markLocked!: () => void;
      const lockRelease = new Promise<void>((resolve) => { releaseLock = resolve; });
      const lockReady = new Promise<void>((resolve) => { markLocked = resolve; });
      const lockTx = main.prisma.$transaction(async (tx) => {
        await tx.$queryRawUnsafe(
          'SELECT "id" FROM "telegram_webhook_updates" WHERE "id" = $1::uuid FOR UPDATE',
          first.row.id,
        );
        markLocked();
        await lockRelease;
      });
      await lockReady;
      const claimed = await clientB.inbox.claimNext('worker-b');
      expect(claimed?.id).toBe(second.row.id);
      releaseLock();
      await lockTx;
      const next = await clientA.inbox.claimNext('worker-a');
      expect(next?.id).toBe(first.row.id);
    });

    it('claims due retries fairly, does not claim future retries, and recovers only expired leases', async () => {
      const fresh = await main.inbox.acceptUpdate(commandEvent(2020, 810020));
      const retry = await main.inbox.acceptUpdate(commandEvent(2021, 810021));
      const future = await main.inbox.acceptUpdate(commandEvent(2022, 810022));
      const old = new Date(Date.now() - 3600_000);
      const due = new Date(Date.now() - 120_000);
      const later = new Date(Date.now() + 3600_000);
      await main.prisma.$executeRawUnsafe(
        'UPDATE "telegram_webhook_updates" SET "received_at" = $2, "next_attempt_at" = $3 WHERE "id" = $1::uuid',
        retry.row.id,
        old,
        due,
      );
      await main.prisma.$executeRawUnsafe(
        'UPDATE "telegram_webhook_updates" SET "received_at" = $2 WHERE "id" = $1::uuid',
        fresh.row.id,
        new Date(),
      );
      await main.prisma.$executeRawUnsafe(
        'UPDATE "telegram_webhook_updates" SET "next_attempt_at" = $2 WHERE "id" = $1::uuid',
        future.row.id,
        later,
      );
      const claimed = await main.inbox.claimNext('worker-a');
      expect(claimed?.id).toBe(retry.row.id);

      const processingActive = await main.inbox.acceptUpdate(commandEvent(2023, 810023));
      const processingExpired = await main.inbox.acceptUpdate(commandEvent(2024, 810024));
      const remainingIds = [
        (await main.inbox.claimNext('worker-a'))?.id,
        (await main.inbox.claimNext('worker-a'))?.id,
        (await main.inbox.claimNext('worker-a'))?.id,
      ];
      expect(remainingIds.sort()).toEqual([fresh.row.id, processingActive.row.id, processingExpired.row.id].sort());
      expect(await main.inbox.claimNext('worker-a')).toBeNull(); // future retry excluded.

      const expiredRow = await main.prisma.$queryRawUnsafe<{ id: string }[]>(
        'SELECT "id" FROM "telegram_webhook_updates" WHERE "update_id" = 2024',
      );
      await expireLease(expiredRow[0]!.id);
      const reclaimed = await clientB.inbox.reclaimExpired('worker-b');
      expect(reclaimed?.id).toBe(expiredRow[0]!.id);
      expect(reclaimed?.attemptCount).toBe(2);
      expect(reclaimed?.fencingToken).toBe(2n);
      expect(reclaimed?.leaseOwner).toBe('worker-b');
      expect(await clientB.inbox.reclaimExpired('worker-b')).toBeNull();
    });

    it('increments attempts and fencing once per claim, keeps retry delay, and exhausts at five', async () => {
      await main.inbox.acceptUpdate(commandEvent(2030, 810030));
      const first = await claimFor(2030, 'worker-a');
      expect(await main.inbox.renewLease(first)).toBe(true);
      const afterRenew = await main.prisma.$queryRawUnsafe<{ attempt_count: number; fencing_token: string; status: string }[]>(
        'SELECT "attempt_count","fencing_token"::text,"status" FROM "telegram_webhook_updates" WHERE "update_id" = 2030',
      );
      expect(afterRenew[0]).toEqual({ attempt_count: 1, fencing_token: '1', status: 'processing' });

      expect(await main.inbox.scheduleRetry({ ...first, delaySeconds: 3600, errorCode: 'rate_limited' })).toBe(true);
      const retried = await main.prisma.$queryRawUnsafe<{ status: string; attempt_count: number; fencing_token: string; next_at: Date }[]>(
        'SELECT "status","attempt_count","fencing_token"::text,"next_attempt_at" AS next_at FROM "telegram_webhook_updates" WHERE "update_id" = 2030',
      );
      expect(retried[0]?.status).toBe('received');
      expect(retried[0]?.attempt_count).toBe(1);
      expect(retried[0]?.fencing_token).toBe('1');
      expect(retried[0]!.next_at.getTime()).toBeGreaterThan(Date.now() + 3500_000);
      await main.prisma.$executeRawUnsafe(
        'UPDATE "telegram_webhook_updates" SET "next_attempt_at" = clock_timestamp() - interval \'1 second\' WHERE "update_id" = 2030',
      );
      const second = await main.inbox.claimNext('worker-b');
      expect(second?.updateId).toBe(2030n);
      expect(second?.attemptCount).toBe(2);
      expect(second?.fencingToken).toBe(2n);
      await expireLease(second!.id);
      let current = await main.inbox.reclaimExpired('worker-b');
      expect(current?.attemptCount).toBe(3);
      await expireLease(current!.id);
      current = await main.inbox.reclaimExpired('worker-b');
      expect(current?.attemptCount).toBe(4);
      await expireLease(current!.id);
      current = await main.inbox.reclaimExpired('worker-b');
      expect(current?.attemptCount).toBe(5);
      expect(current?.fencingToken).toBe(5n);
      await expireLease(current!.id);
      expect(await main.inbox.reclaimExpired('worker-b')).toBeNull();
      expect(await main.inbox.finalizeExhausted()).toEqual([current!.id]);
      const exhausted = await main.prisma.$queryRawUnsafe<{ status: string; terminal_at: Date; last_error_code: string }[]>(
        'SELECT "status","terminal_at","last_error_code" FROM "telegram_webhook_updates" WHERE "update_id" = 2030',
      );
      expect(exhausted[0]?.status).toBe('failed');
      expect(exhausted[0]?.terminal_at).not.toBeNull();
      expect(exhausted[0]?.last_error_code).toBe('lease_expired');
    });

    it('finalizes stranded received rows at the cap and never reclaims terminal rows', async () => {
      await seedInboxRaw({ id: uuid(30), updateId: 2040n, status: 'received', attemptCount: 5 });
      expect(await main.inbox.finalizeExhausted()).toEqual([uuid(30)]);
      const failed = await main.prisma.$queryRawUnsafe<{ status: string; last_error_code: string }[]>(
        'SELECT "status","last_error_code" FROM "telegram_webhook_updates" WHERE "update_id" = 2040',
      );
      expect(failed[0]).toEqual({ status: 'failed', last_error_code: 'attempts_exhausted' });
      expect(await main.inbox.claimNext('worker')).toBeNull();
      expect(await main.inbox.reclaimExpired('worker')).toBeNull();
      expect(await main.inbox.finalizeExhausted()).toEqual([]);
    });
  });

  describe('C. Fencing', () => {
    it('rejects stale completion, retry, failure, ignore and renewal after reclaim', async () => {
      await main.inbox.acceptUpdate(commandEvent(3001, 820001));
      const original = await claimFor(3001, 'worker-a');
      await expireLease(original.id);
      const reclaimed = await main.inbox.reclaimExpired('worker-b');
      expect(reclaimed?.fencingToken).toBe(2n);
      expect(await main.inbox.complete(original)).toBe(false);
      expect(await main.inbox.scheduleRetry({ ...original, delaySeconds: 5, errorCode: 'retry' })).toBe(false);
      expect(await main.inbox.fail({ ...original, errorCode: 'handler_failed' })).toBe(false);
      expect(await main.inbox.ignore({ ...original, reasonCode: 'linking_disabled' })).toBe(false);
      expect(await main.inbox.renewLease(original)).toBe(false);
      const row = await main.prisma.$queryRawUnsafe<{ status: string; lease_owner: string; fencing_token: string; attempt_count: number; reason_code: string | null }[]>(
        'SELECT "status","lease_owner","fencing_token"::text,"attempt_count","reason_code" FROM "telegram_webhook_updates" WHERE "update_id" = 3001',
      );
      expect(row[0]).toEqual({ status: 'processing', lease_owner: 'worker-b', fencing_token: '2', attempt_count: 2, reason_code: null });
    });

    it('rejects operations from a worker whose lease has expired', async () => {
      await main.inbox.acceptUpdate(commandEvent(3002, 820002));
      const current = await claimFor(3002, 'worker-a');
      await expireLease(current.id);
      expect(await main.inbox.renewLease(current)).toBe(false);
      expect(await main.inbox.complete(current)).toBe(false);
      expect(await main.inbox.scheduleRetry({ ...current, delaySeconds: 5, errorCode: 'retry' })).toBe(false);
      expect(await main.inbox.fail({ ...current, errorCode: 'handler_failed' })).toBe(false);
      expect(await main.inbox.ignore({ ...current, reasonCode: 'linking_disabled' })).toBe(false);
      const row = await main.prisma.$queryRawUnsafe<{ status: string; lease_owner: string; fencing_token: string }[]>(
        'SELECT "status","lease_owner","fencing_token"::text FROM "telegram_webhook_updates" WHERE "update_id" = 3002',
      );
      expect(row[0]).toEqual({ status: 'processing', lease_owner: 'worker-a', fencing_token: '1' });
    });

    it('commits chat and inbox changes together in completeWithDomain', async () => {
      const event = commandEvent(3003, 820003);
      const accepted = await main.inbox.acceptUpdate(event);
      const fence = await claimFor(3003, 'worker-a');
      const result = await main.inbox.completeWithDomain(fence, async (tx) => {
        const chat = await main.chat.recordBotStart(
          { telegramChatId: 820003, telegramUserId: 820003 },
          tx,
        );
        return chat;
      });
      expect(result.botStartedAt).not.toBeNull();
      const inbox = await main.prisma.$queryRawUnsafe<{ status: string; terminal_at: Date }[]>(
        'SELECT "status","terminal_at" FROM "telegram_webhook_updates" WHERE "id" = $1::uuid',
        accepted.row.id,
      );
      expect(inbox[0]?.status).toBe('processed');
      expect(inbox[0]?.terminal_at).not.toBeNull();
    });

    it('checks expiry after a lock wait for every fenced operation', async () => {
      const fences = await Promise.all(Array.from({ length: 6 }, async (_, index) => {
        const { row } = await main.inbox.acceptUpdate(commandEvent(31000 + index));
        return markProcessing(row.id);
      }));
      await main.prisma.$executeRaw`UPDATE telegram_webhook_updates
        SET lease_expires_at = clock_timestamp() + interval '2 seconds'
        WHERE update_id BETWEEN 31000 AND 31005`;
      let domainCalls = 0;
      let pending: Promise<PromiseSettledResult<boolean>[]> | undefined;
      try {
        await main.inbox.transaction(async tx => {
          await tx.$queryRaw`SELECT id FROM telegram_webhook_updates
            WHERE update_id BETWEEN 31000 AND 31005 FOR UPDATE`;
          pending = Promise.allSettled([
            clientA.inbox.renewLease(fences[0]!),
            clientA.inbox.complete(fences[1]!),
            clientB.inbox.scheduleRetry({ ...fences[2]!, delaySeconds: 2, errorCode: 'retry' }),
            clientB.inbox.fail({ ...fences[3]!, errorCode: 'handler_failed' }),
            clientC.inbox.ignore({ ...fences[4]!, reasonCode: 'unsupported_command' }),
            clientC.inbox.completeWithDomain(fences[5]!, async () => {
              domainCalls++;
              return true;
            }),
          ]);
          // Observe all six contenders before expiry, then hold the unmodified
          // rows until the database clock has crossed the lease deadline.
          await vi.waitFor(async () => {
            const [state] = await tx.$queryRaw<{ waiting: number; live: boolean }[]>`
              SELECT (SELECT count(DISTINCT pid)::int FROM pg_locks
                WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))) AS waiting,
                min(lease_expires_at) > clock_timestamp() AS live FROM telegram_webhook_updates`;
            expect(state).toEqual({ waiting: 6, live: true });
          }, { timeout: 3000 });
          await vi.waitFor(async () => {
            const [state] = await tx.$queryRaw<{ expired: boolean }[]>`
              SELECT max(lease_expires_at) <= clock_timestamp() AS expired FROM telegram_webhook_updates`;
            expect(state?.expired).toBe(true);
          }, { timeout: 4000 });
        });
      } finally {
        await pending;
      }
      const outcomes = await pending;
      expect(outcomes?.slice(0, 5)).toEqual(Array(5).fill({ status: 'fulfilled', value: false }));
      expect(outcomes?.[5]).toMatchObject({ status: 'rejected', reason: expect.any(TelegramLeaseLostError) });
      expect(domainCalls).toBe(0);
    });

    it('rolls back a completed chat write when the lease expires inside the transaction', async () => {
      const identity = { telegramChatId: 820005, telegramUserId: 820005 };
      await main.inbox.acceptUpdate(commandEvent(3050, 820005));
      const fence = await claimFor(3050);
      let wrote = false;
      await expect(main.inbox.completeWithDomain(fence, async tx => {
        const chat = await main.chat.recordBotStart(identity, tx);
        expect(chat.botStartedAt).toBeInstanceOf(Date);
        wrote = true;
        // Fault injection after the write, without waiting for wall-clock expiry.
        expect(await tx.$executeRaw`UPDATE telegram_webhook_updates SET
          lease_expires_at = clock_timestamp() - interval '1 second'
          WHERE id = ${fence.id}::uuid`).toBe(1);
      })).rejects.toBeInstanceOf(TelegramLeaseLostError);
      expect(wrote).toBe(true);
      expect(await main.chat.findByTelegramChatId(820005)).toBeNull();
      expect(await main.inbox.findById(fence.id)).toMatchObject({ status: 'processing', terminalAt: null });
    });

    it('allows exactly one fenced transition when retry races completion', async () => {
      await main.inbox.acceptUpdate(commandEvent(3051, 820006));
      const fence = await claimFor(3051);
      const retry = { ...fence, delaySeconds: 60, errorCode: 'transient' };
      const [done, scheduled] = await Promise.all([
        clientA.inbox.complete(fence), clientB.inbox.scheduleRetry(retry),
      ]);
      expect(Number(done) + Number(scheduled)).toBe(1);
      const row = await main.inbox.findById(fence.id);
      expect(row).toMatchObject({
        status: done ? 'processed' : 'received', attemptCount: 1, leaseOwner: null,
        terminalAt: done ? expect.any(Date) : null, nextAttemptAt: scheduled ? expect.any(Date) : null,
        lastErrorCode: done ? null : 'transient',
      });
      expect(await main.inbox.complete(fence)).toBe(false);
      expect(await main.inbox.scheduleRetry(retry)).toBe(false);
      expect(await main.inbox.findById(fence.id)).toEqual(row);
    });

    it('rejects an obsolete fence before domain work after reclaim', async () => {
      const identity = { telegramChatId: 820004, telegramUserId: 820004 };
      await main.chat.ensurePrivateChat(identity);
      const event = commandEvent(3004, 820004);
      await main.inbox.acceptUpdate(event);
      const original = await claimFor(3004, 'worker-a');
      await expireLease(original.id);
      expect(await main.inbox.reclaimExpired('worker-b')).not.toBeNull();
      await expect(
        main.inbox.completeWithDomain(original, async (tx) => {
          await main.chat.recordBotStart(identity, tx);
          return 'domain-mutation';
        }),
      ).rejects.toBeInstanceOf(TelegramLeaseLostError);
      const chat = await main.chat.findByTelegramChatId(820004);
      expect(chat?.botStartedAt).toBeNull();
      const inbox = await main.prisma.$queryRawUnsafe<{ status: string; lease_owner: string; fencing_token: string }[]>(
        'SELECT "status","lease_owner","fencing_token"::text FROM "telegram_webhook_updates" WHERE "update_id" = 3004',
      );
      expect(inbox[0]).toEqual({ status: 'processing', lease_owner: 'worker-b', fencing_token: '2' });
    });
  });

  describe('D. Chat identity, start, language, interaction and blocked state', () => {
    it('handles concurrent safe upsert for one private identity', async () => {
      const identity = { telegramChatId: 830001, telegramUserId: 830001 };
      const rows = await Promise.all([
        clientA.chat.ensurePrivateChat(identity),
        clientB.chat.ensurePrivateChat(identity),
        clientC.chat.ensurePrivateChat(identity),
      ]);
      expect(new Set(rows.map((row) => row.id)).size).toBe(1);
      const count = await main.prisma.$queryRawUnsafe<{ count: string }[]>(
        'SELECT count(*)::text AS count FROM "telegram_chats" WHERE "telegram_chat_id" = 830001',
      );
      expect(count[0]?.count).toBe('1');
    });

    it('preserves the first bot_started_at on repeated start and keeps language through ordinary interaction', async () => {
      const identity = { telegramChatId: 830010, telegramUserId: 830010 };
      const first = await main.chat.recordBotStart(identity);
      expect(first.botStartedAt).not.toBeNull();
      const second = await main.chat.recordBotStart(identity);
      expect(second.botStartedAt?.getTime()).toBe(first.botStartedAt?.getTime());
      expect(second.notificationsEnabled).toBe(false);
      expect(second.language).toBeNull();

      await main.inbox.acceptUpdate(languageEvent(3010, 830010, 'ru'));
      const fence = await claimFor(3010, 'worker-a');
      const applied = await main.inbox.completeWithDomain(fence, (tx, source) =>
        main.chat.applyLanguagePreference(identity, source, tx),
      );
      expect(applied.applied).toBe(true);
      expect(applied.chat.language).toBe('ru');
      const interaction = await main.chat.recordInteraction(identity);
      expect(interaction.language).toBe('ru');
      expect(interaction.botStartedAt?.getTime()).toBe(first.botStartedAt?.getTime());
    });

    it('fails conflicting Telegram identities safely without reassigning ownership', async () => {
      await main.prisma.$executeRawUnsafe(
        'INSERT INTO "telegram_chats" ("id","telegram_chat_id","telegram_user_id","last_interaction_at","created_at") VALUES ($1::uuid,555001,666001,clock_timestamp(),clock_timestamp())',
        uuid(40),
      );
      await expect(
        main.chat.ensurePrivateChat({ telegramChatId: 555001, telegramUserId: 555001 }),
      ).rejects.toBeInstanceOf(TelegramIdentityConflictError);
      await expect(
        main.chat.ensurePrivateChat({ telegramChatId: 666001, telegramUserId: 666001 }),
      ).rejects.toBeInstanceOf(TelegramIdentityConflictError);
      const row = await main.prisma.$queryRawUnsafe<{ telegram_chat_id: string; telegram_user_id: string }[]>(
        'SELECT "telegram_chat_id"::text,"telegram_user_id"::text FROM "telegram_chats" WHERE "id" = $1::uuid',
        uuid(40),
      );
      expect(row[0]).toEqual({ telegram_chat_id: '555001', telegram_user_id: '666001' });
    });

    it('never moves last_interaction_at backwards and preserves linked/unlinked/notification state', async () => {
      const identity = { telegramChatId: 830020, telegramUserId: 830020 };
      const created = await main.chat.ensurePrivateChat(identity);
      expect(created.lastInteractionAt).not.toBeNull();
      const past = new Date(Date.now() - 3600_000);
      const future = new Date(Date.now() + 3600_000);
      await main.prisma.$executeRawUnsafe(
        'UPDATE "telegram_chats" SET "last_interaction_at" = $2 WHERE "id" = $1::uuid',
        created.id,
        future,
      );
      const keptFuture = await main.chat.recordInteraction(identity);
      expect(keptFuture.lastInteractionAt.getTime()).toBe(future.getTime());
      await main.prisma.$executeRawUnsafe(
        'UPDATE "telegram_chats" SET "last_interaction_at" = $2 WHERE "id" = $1::uuid',
        created.id,
        past,
      );
      const moved = await main.chat.recordInteraction(identity);
      expect(moved.lastInteractionAt.getTime()).toBeGreaterThanOrEqual(Date.now() - 1000);

      await seedUser(uuid(50), '+998900050050');
      const linkedId = uuid(51);
      const unlinkedAt = new Date(Date.now() - 5 * 24 * 3600_000);
      await main.prisma.$executeRawUnsafe(
        `INSERT INTO "telegram_chats" ("id","user_id","telegram_chat_id","telegram_user_id","language","notifications_enabled","last_interaction_at","unlinked_at","created_at")
         VALUES ($1::uuid,$2::uuid,830051,830051,'ru',true,clock_timestamp(),NULL,clock_timestamp())`,
        linkedId,
        uuid(50),
      );
      const linked = await main.chat.recordBotStart({ telegramChatId: 830051, telegramUserId: 830051 });
      expect(linked.userId).toBe(uuid(50));
      expect(linked.unlinkedAt).toBeNull();
      expect(linked.notificationsEnabled).toBe(true);
      expect(linked.language).toBe('ru');

      const unlinkedId = uuid(52);
      await main.prisma.$executeRawUnsafe(
        `INSERT INTO "telegram_chats" ("id","user_id","telegram_chat_id","telegram_user_id","language","notifications_enabled","last_interaction_at","unlinked_at","created_at")
         VALUES ($1::uuid,NULL,830052,830052,'uz-Latn',false,clock_timestamp(),$2,clock_timestamp())`,
        unlinkedId,
        unlinkedAt,
      );
      const unlinked = await main.chat.recordInteraction({ telegramChatId: 830052, telegramUserId: 830052 });
      expect(unlinked.userId).toBeNull();
      expect(unlinked.unlinkedAt?.getTime()).toBe(unlinkedAt.getTime());
      expect(unlinked.language).toBe('uz-Latn');
    });

    it('keeps bot_blocked_at consistent with bot_started_at and allows clearing it', async () => {
      const identity = { telegramChatId: 830030, telegramUserId: 830030 };
      await main.chat.recordBotStart(identity);
      const blocked = await main.chat.setBotBlocked(identity, true);
      expect(blocked.botBlockedAt).not.toBeNull();
      expect(blocked.botBlockedAt!.getTime()).toBeGreaterThanOrEqual(blocked.botStartedAt!.getTime());
      const blockedAgain = await main.chat.setBotBlocked(identity, true);
      expect(blockedAgain.botBlockedAt?.getTime()).toBe(blocked.botBlockedAt?.getTime());
      const unblocked = await main.chat.setBotBlocked(identity, false);
      expect(unblocked.botBlockedAt).toBeNull();

      const beforeStart = { telegramChatId: 830031, telegramUserId: 830031 };
      const blockedFirst = await main.chat.setBotBlocked(beforeStart, true);
      expect(blockedFirst.botStartedAt).toBeNull();
      const started = await main.chat.recordBotStart(beforeStart);
      expect(started.botStartedAt).not.toBeNull();
      expect(started.botBlockedAt!.getTime()).toBeGreaterThanOrEqual(started.botStartedAt!.getTime());
    });

    it('compares language order in PostgreSQL with microsecond precision and blocks a delayed older callback with larger update_id', async () => {
      const identity = { telegramChatId: 830040, telegramUserId: 830040 };
      await main.chat.ensurePrivateChat(identity);
      await main.inbox.acceptUpdate(languageEvent(3202, 830040, 'ru', 'cb-3202'));
      await main.inbox.acceptUpdate(languageEvent(3201, 830040, 'uz-Latn', 'cb-3201'));
      const olderId = await languageRowId(3202);
      const newerId = await languageRowId(3201);
      // Both timestamps are inside the same millisecond. A JavaScript Date
      // would truncate both to .123 and mis-order by update_id.
      await main.prisma.$executeRawUnsafe(
        `UPDATE "telegram_webhook_updates"
         SET "received_at" = date_trunc('day', clock_timestamp()) - interval '1 day' + interval '123456 microseconds'
         WHERE "id" = $1::uuid`,
        olderId,
      );
      await main.prisma.$executeRawUnsafe(
        `UPDATE "telegram_webhook_updates"
         SET "received_at" = (SELECT "received_at" FROM "telegram_webhook_updates" WHERE "update_id" = 3202) + interval '1 microsecond'
         WHERE "id" = $1::uuid`,
        newerId,
      );
      const micros = await main.prisma.$queryRawUnsafe<{ older: string; newer: string }[]>(
        `SELECT
           to_char((SELECT "received_at" FROM "telegram_webhook_updates" WHERE "id" = $1::uuid), 'US') AS older,
           to_char((SELECT "received_at" FROM "telegram_webhook_updates" WHERE "id" = $2::uuid), 'US') AS newer`,
        olderId,
        newerId,
      );
      expect(micros[0]).toEqual({ older: '123456', newer: '123457' });

      const olderFence = await markProcessing(olderId, 'worker-older');
      const newerFence = await markProcessing(newerId, 'worker-newer');
      const newerResult = await main.inbox.completeWithDomain(
        newerFence,
        (tx, source) => main.chat.applyLanguagePreference(identity, source, tx),
      );
      expect(newerResult.applied).toBe(true);
      if (newerResult.applied) {
        expect(newerResult.chat.language).toBe('uz-Latn');
      }

      const delayedResult = await main.inbox.completeWithDomain(
        olderFence,
        (tx, source) => main.chat.applyLanguagePreference(identity, source, tx),
      );
      expect(delayedResult.applied).toBe(false);
      if (!delayedResult.applied) {
        expect(delayedResult.reason).toBe('stale_update');
      }
      const chat = await main.chat.findByTelegramChatId(830040);
      expect(chat?.language).toBe('uz-Latn');
    });

    it('keeps the newer choice when simultaneous callbacks have identical receipt timestamps', async () => {
      const identity = { telegramChatId: 830046, telegramUserId: 830046 };
      await main.chat.ensurePrivateChat(identity);
      const older = await seedProcessingLanguage(uuid(253), 3353n, 830046n, 'uz-Latn');
      const newer = await seedProcessingLanguage(uuid(254), 3354n, 830046n, 'ru');
      await main.prisma.$executeRaw`UPDATE telegram_webhook_updates SET received_at = statement_timestamp()
        WHERE update_id IN (3353, 3354)`;
      let arrived = 0;
      let release!: () => void;
      const bothLocked = new Promise<void>(resolve => { release = resolve; });
      const apply = (client: Client, fence: typeof older) =>
        client.inbox.completeWithDomain(fence, async (tx, source) => {
          if (++arrived === 2) release();
          await bothLocked;
          return client.chat.applyLanguagePreference(identity, source, tx);
        });
      const outcomes = await Promise.all([apply(clientA, older), apply(clientB, newer)]);
      expect(outcomes[1].applied).toBe(true);
      expect((await main.chat.findByTelegramChatId(830046))?.language).toBe('ru');
      for (const fence of [older, newer]) {
        expect((await main.inbox.findById(fence.id))?.status).toBe('processed');
      }
    });

    it('recognizes a real serializable write conflict and rolls back the losing update', async () => {
      const { row } = await main.inbox.acceptUpdate(commandEvent(31006));
      const conflict = clientA.prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM telegram_webhook_updates WHERE update_id = 31006`;
        const claimed = await clientB.inbox.claimNext('winner');
        expect(claimed?.id).toBe(row.id);
        await tx.$executeRaw`UPDATE telegram_webhook_updates SET attempt_count = 2 WHERE update_id = 31006`;
      }, { isolationLevel: 'Serializable' });
      const [result] = await Promise.allSettled([conflict]);
      if (result.status !== 'rejected') throw new Error('expected serialization failure');
      expect(result.reason).toMatchObject({ code: 'P2010', meta: {
        driverAdapterError: { cause: { originalCode: '40001' } },
      } });
      expect(classifyWorkerError(result.reason)).toBe('retryable_transaction');
      expect(await main.inbox.findById(row.id)).toMatchObject({ attemptCount: 1, leaseOwner: 'winner' });
    });

    it('accepts a provable preference just inside the retention window', async () => {
      const identity = { telegramChatId: 830045, telegramUserId: 830045 };
      const fence = await seedProcessingLanguage(uuid(252), 3352n, 830045n, 'ru');
      await main.prisma.$executeRaw`UPDATE telegram_webhook_updates SET
        received_at = clock_timestamp() - interval '30 days' + interval '1 minute'
        WHERE update_id = 3352`;
      const result = await main.inbox.completeWithDomain(fence, (tx, source) =>
        main.chat.applyLanguagePreference(identity, source, tx));
      expect(result).toMatchObject({ applied: true, changed: true, chat: { language: 'ru' } });
    });

    it('rejects an aged source even after newer history has been removed', async () => {
      const identity = { telegramChatId: 830043, telegramUserId: 830043 };
      const newer = await seedProcessingLanguage(uuid(250), 3350n, 830043n, 'ru');
      await main.inbox.completeWithDomain(newer, (tx, source) =>
        main.chat.applyLanguagePreference(identity, source, tx));
      await main.prisma.$executeRaw`DELETE FROM "telegram_webhook_updates" WHERE "update_id" = 3350`;
      const delayed = await seedProcessingLanguage(uuid(251), 3351n, 830043n, 'uz-Latn');
      await main.prisma.$executeRaw`UPDATE "telegram_webhook_updates"
        SET "received_at" = clock_timestamp() - interval '30 days' WHERE "update_id" = 3351`;
      const result = await main.inbox.completeWithDomain(delayed, (tx, source) =>
        main.chat.applyLanguagePreference(identity, source, tx));
      expect(result).toMatchObject({ applied: false, reason: 'stale_update', chat: { language: 'ru' } });
      expect((await main.chat.findByTelegramChatId(830043))?.language).toBe('ru');
    });

    it('reports exactly one first start across two transactions', async () => {
      const identity = { telegramChatId: 830044, telegramUserId: 830044 };
      let arrived = 0;
      let release!: () => void;
      const barrier = new Promise<void>(resolve => { release = resolve; });
      const start = () => main.inbox.transaction(async tx => {
        if (++arrived === 2) release();
        await barrier;
        return main.chat.recordBotStartWithFirstStart(identity, tx);
      });
      const [a, b] = await Promise.all([start(), start()]);
      expect([a.firstStart, b.firstStart].sort()).toEqual([false, true]);
      expect(a.chat.botStartedAt).toBeInstanceOf(Date);
      expect(b.chat.botStartedAt).toEqual(a.chat.botStartedAt);
    });

    it('uses update_id as a deterministic tie-break only when received_at is identical', async () => {
      const identity = { telegramChatId: 830041, telegramUserId: 830041 };
      await main.chat.ensurePrivateChat(identity);
      await main.inbox.acceptUpdate(languageEvent(3302, 830041, 'uz-Latn', 'cb-3302'));
      await main.inbox.acceptUpdate(languageEvent(3303, 830041, 'ru', 'cb-3303'));
      const olderId = await languageRowId(3302);
      const newerId = await languageRowId(3303);
      await main.prisma.$executeRawUnsafe(
        `UPDATE "telegram_webhook_updates"
         SET "received_at" = date_trunc('day', clock_timestamp()) - interval '1 day' + interval '123456 microseconds'
         WHERE "id" = ANY (ARRAY[$1::uuid, $2::uuid])`,
        olderId,
        newerId,
      );
      const olderFence = await markProcessing(olderId, 'worker-older');
      const newerFence = await markProcessing(newerId, 'worker-newer');
      const newerResult = await main.inbox.completeWithDomain(
        newerFence,
        (tx, source) => main.chat.applyLanguagePreference(identity, source, tx),
      );
      expect(newerResult.applied).toBe(true);
      const olderResult = await main.inbox.completeWithDomain(
        olderFence,
        (tx, source) => main.chat.applyLanguagePreference(identity, source, tx),
      );
      expect(olderResult.applied).toBe(false);
      if (!olderResult.applied) {
        expect(olderResult.reason).toBe('stale_update');
      }
      const chat = await main.chat.findByTelegramChatId(830041);
      expect(chat?.language).toBe('ru');
    });

    it('does not classify a newer callback as stale when an older callback was processed first', async () => {
      const identity = { telegramChatId: 830042, telegramUserId: 830042 };
      await main.chat.ensurePrivateChat(identity);
      await main.inbox.acceptUpdate(languageEvent(3311, 830042, 'ru', 'cb-3311'));
      await main.inbox.acceptUpdate(languageEvent(3312, 830042, 'uz-Latn', 'cb-3312'));
      const olderId = await languageRowId(3311);
      const newerId = await languageRowId(3312);
      await main.prisma.$executeRawUnsafe(
        `UPDATE "telegram_webhook_updates"
         SET "received_at" = date_trunc('day', clock_timestamp()) - interval '1 day' + interval '123456 microseconds'
         WHERE "id" = ANY (ARRAY[$1::uuid, $2::uuid])`,
        olderId,
        newerId,
      );
      const olderFence = await markProcessing(olderId, 'worker-older');
      const newerFence = await markProcessing(newerId, 'worker-newer');
      const olderResult = await main.inbox.completeWithDomain(
        olderFence,
        (tx, source) => main.chat.applyLanguagePreference(identity, source, tx),
      );
      expect(olderResult.applied).toBe(true);
      const newerResult = await main.inbox.completeWithDomain(
        newerFence,
        (tx, source) => main.chat.applyLanguagePreference(identity, source, tx),
      );
      expect(newerResult.applied).toBe(true);
      if (newerResult.applied) {
        expect(newerResult.chat.language).toBe('uz-Latn');
      }
    });
  });

  describe('F. Language provenance and completion binding', () => {
    it('rejects a wrong or mismatched completion source and rolls back the transaction', async () => {
      const identity = { telegramChatId: 850001, telegramUserId: 850001 };
      await main.chat.ensurePrivateChat(identity);
      const sourceA = await seedProcessingLanguage(uuid(201), 3401n, 850001n, 'ru');
      const sourceB = await seedProcessingLanguage(uuid(202), 3402n, 850002n, 'uz-Latn');
      await expect(
        main.inbox.completeWithDomain(sourceA, (tx, source) =>
          main.chat.applyLanguagePreference(
            identity,
            { ...source, id: sourceB.id, updateId: 3402n },
            tx,
          ),
        ),
      ).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
      expect((await main.chat.findByTelegramChatId(850001))?.language).toBeNull();
      const rowA = await main.prisma.$queryRawUnsafe<{ status: string; lease_owner: string; fencing_token: string }[]>(
        'SELECT "status","lease_owner","fencing_token"::text FROM "telegram_webhook_updates" WHERE "id" = $1::uuid',
        sourceA.id,
      );
      expect(rowA[0]).toEqual({ status: 'processing', lease_owner: 'worker-a', fencing_token: '1' });
      expect((await main.chat.findByTelegramChatId(850002))).toBeNull();

      let called = false;
      await expect(
        main.inbox.completeWithDomain(
          { id: uuid(203), leaseOwner: 'worker-a', fencingToken: 1n },
          async () => {
            called = true;
            return 1;
          },
        ),
      ).rejects.toBeInstanceOf(TelegramLeaseLostError);
      expect(called).toBe(false);
    });

    it('rejects wrong event type, wrong chat, wrong user and wrong language without committing', async () => {
      const identity = { telegramChatId: 850010, telegramUserId: 850010 };
      await main.chat.ensurePrivateChat(identity);
      await seedInboxRaw({
        id: uuid(204),
        updateId: 3410n,
        chatId: 850010n,
        status: 'processing',
        eventType: 'command.start',
        updateType: 'message',
        payload: { kind: 'command', command: 'start' },
        leaseOwner: 'worker-a',
        leaseExpiresAt: new Date(Date.now() + 60_000),
        attemptCount: 1,
        fencingToken: 1n,
      });
      await expect(
        main.inbox.completeWithDomain(
          { id: uuid(204), leaseOwner: 'worker-a', fencingToken: 1n },
          (tx, source) => main.chat.applyLanguagePreference(identity, source, tx),
        ),
      ).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
      expect((await main.chat.findByTelegramChatId(850010))?.language).toBeNull();

      const languageIdentity = { telegramChatId: 850020, telegramUserId: 850020 };
      await main.chat.ensurePrivateChat(languageIdentity);
      const languageSource = await seedProcessingLanguage(uuid(205), 3420n, 850020n, 'ru');
      await expect(
        main.inbox.completeWithDomain(languageSource, (tx, source) =>
          main.chat.applyLanguagePreference(
            { telegramChatId: 850021, telegramUserId: 850021 },
            source,
            tx,
          ),
        ),
      ).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
      expect((await main.chat.findByTelegramChatId(850020))?.language).toBeNull();

      const wrongUserIdentity = { telegramChatId: 850022, telegramUserId: 850022 };
      await main.chat.ensurePrivateChat(wrongUserIdentity);
      const wrongUserSource = { id: uuid(206), leaseOwner: 'worker-a', fencingToken: 1n };
      await seedInboxRaw({
        id: uuid(206),
        updateId: 3421n,
        chatId: 850022n,
        userId: 850099n,
        status: 'processing',
        eventType: 'callback.language',
        updateType: 'callback_query',
        callbackQueryId: 'cb-3421',
        payload: { kind: 'language_callback', language: 'ru' },
        leaseOwner: 'worker-a',
        leaseExpiresAt: new Date(Date.now() + 60_000),
        attemptCount: 1,
        fencingToken: 1n,
      });
      await expect(
        main.inbox.completeWithDomain(wrongUserSource, (tx, source) =>
          main.chat.applyLanguagePreference(wrongUserIdentity, source, tx),
        ),
      ).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
      expect((await main.chat.findByTelegramChatId(850022))?.language).toBeNull();

      const languageMismatchIdentity = { telegramChatId: 850030, telegramUserId: 850030 };
      await main.chat.ensurePrivateChat(languageMismatchIdentity);
      const languageMismatchSource = await seedProcessingLanguage(uuid(207), 3430n, 850030n, 'uz-Latn');
      await expect(
        main.inbox.completeWithDomain(languageMismatchSource, (tx, source) =>
          main.chat.applyLanguagePreference(
            languageMismatchIdentity,
            { ...source, payload: { kind: 'language_callback', language: 'ru' } },
            tx,
          ),
        ),
      ).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
      expect((await main.chat.findByTelegramChatId(850030))?.language).toBeNull();

      const invalidStoredLanguageIdentity = { telegramChatId: 850031, telegramUserId: 850031 };
      await main.chat.ensurePrivateChat(invalidStoredLanguageIdentity);
      const invalidStoredLanguage = await seedProcessingLanguage(uuid(208), 3431n, 850031n, 'ru');
      await main.prisma.$executeRawUnsafe(
        'UPDATE "telegram_webhook_updates" SET "payload" = $2::jsonb WHERE "id" = $1::uuid',
        invalidStoredLanguage.id,
        JSON.stringify({ kind: 'language_callback', language: 'en' }),
      );
      await expect(
        main.inbox.completeWithDomain(invalidStoredLanguage, (tx, source) =>
          main.chat.applyLanguagePreference(invalidStoredLanguageIdentity, source, tx),
        ),
      ).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
      expect((await main.chat.findByTelegramChatId(850031))?.language).toBeNull();
    });

    it('rejects stale fence, expired lease and terminal source before any domain mutation', async () => {
      const identity = { telegramChatId: 850040, telegramUserId: 850040 };
      await main.chat.ensurePrivateChat(identity);
      const staleSource = await seedProcessingLanguage(uuid(210), 3440n, 850040n, 'ru');
      let called = false;
      await expect(
        main.inbox.completeWithDomain(
          { id: staleSource.id, leaseOwner: staleSource.leaseOwner, fencingToken: 2n },
          async () => {
            called = true;
            return 1;
          },
        ),
      ).rejects.toBeInstanceOf(TelegramLeaseLostError);
      expect(called).toBe(false);

      await main.prisma.$executeRawUnsafe(
        `UPDATE "telegram_webhook_updates"
         SET "lease_expires_at" = clock_timestamp() - interval '1 second'
         WHERE "id" = $1::uuid`,
        staleSource.id,
      );
      await expect(
        main.inbox.completeWithDomain(staleSource, async () => {
          called = true;
          return 1;
        }),
      ).rejects.toBeInstanceOf(TelegramLeaseLostError);
      expect(called).toBe(false);

      const terminalSource = await seedProcessingLanguage(uuid(211), 3441n, 850040n, 'ru');
      await main.prisma.$executeRawUnsafe(
        `UPDATE "telegram_webhook_updates"
         SET "status" = 'processed',
             "terminal_at" = clock_timestamp(),
             "lease_owner" = NULL,
             "lease_expires_at" = NULL
         WHERE "id" = $1::uuid`,
        terminalSource.id,
      );
      await expect(
        main.inbox.completeWithDomain(terminalSource, async () => {
          called = true;
          return 1;
        }),
      ).rejects.toBeInstanceOf(TelegramLeaseLostError);
      expect(called).toBe(false);
      expect((await main.chat.findByTelegramChatId(850040))?.language).toBeNull();
    });

    it('prevents unguarded standalone language mutations outside completeWithDomain', async () => {
      const identity = { telegramChatId: 850050, telegramUserId: 850050 };
      await main.chat.ensurePrivateChat(identity);
      const snapshot = {
        id: uuid(220),
        updateId: 3450n,
        updateType: 'callback_query',
        schemaVersion: 1,
        eventType: 'callback.language',
        telegramUserId: 850050n,
        telegramChatId: 850050n,
        callbackQueryId: 'cb-3450',
        payload: { kind: 'language_callback', language: 'ru' },
        leaseOwner: 'worker-a',
        fencingToken: 1n,
      };
      await expect(
        main.chat.transaction((tx) => main.chat.applyLanguagePreference(identity, snapshot, tx)),
      ).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
      expect((await main.chat.findByTelegramChatId(850050))?.language).toBeNull();
    });
  });

  describe('E. Retention cleanup', () => {
    it('deletes only terminal inbox rows older than the cutoff and is idempotent', async () => {
      const old = new Date(Date.now() - 31 * 24 * 3600_000);
      const recent = new Date(Date.now() - 29 * 24 * 3600_000);
      await seedInboxRaw({ id: uuid(60), updateId: 4001n, status: 'processed', terminalAt: old });
      await seedInboxRaw({ id: uuid(61), updateId: 4002n, status: 'failed', terminalAt: old });
      await seedInboxRaw({ id: uuid(62), updateId: 4003n, status: 'ignored', reason: 'unsupported_message', terminalAt: old });
      await seedInboxRaw({ id: uuid(63), updateId: 4004n, status: 'processed', terminalAt: recent });
      await seedInboxRaw({ id: uuid(64), updateId: 4005n, status: 'received', receivedAt: old });
      await seedInboxRaw({ id: uuid(65), updateId: 4006n, status: 'processing', receivedAt: old, leaseOwner: 'worker', leaseExpiresAt: new Date(Date.now() + 3600_000), attemptCount: 1, fencingToken: 1n });
      const deleted = await main.inbox.cleanupTerminal();
      expect([...deleted].sort()).toEqual([uuid(60), uuid(61), uuid(62)]);
      expect(await main.inbox.cleanupTerminal()).toEqual([]);
      const remaining = await main.prisma.$queryRawUnsafe<{ update_id: string }[]>(
        'SELECT "update_id"::text FROM "telegram_webhook_updates" ORDER BY "update_id"',
      );
      expect(remaining.map((r) => r.update_id)).toEqual(['4004', '4005', '4006']);
    });

    it('caps inbox cleanup at 100 rows per batch with deterministic order and repeats', async () => {
      for (let i = 0; i < 105; i += 1) {
        await seedInboxRaw({
          id: uuid(1000 + i),
          updateId: BigInt(5000 + i),
          status: 'processed',
          terminalAt: new Date(Date.now() - (40 * 24 * 3600_000) - i * 1000),
        });
      }
      const first = await main.inbox.cleanupTerminal(100);
      expect(first).toHaveLength(100);
      const second = await main.inbox.cleanupTerminal(100);
      expect(second).toHaveLength(5);
      expect(await main.inbox.cleanupTerminal(100)).toEqual([]);
    });

    it('applies guest, unlinked, deleted-user and active-linked chat retention rules', async () => {
      const old = new Date(Date.now() - 40 * 24 * 3600_000);
      const recent = new Date(Date.now() - 5 * 24 * 3600_000);
      await seedUser(uuid(70), '+998900070070');
      await seedUser(uuid(71), '+998900071071', old);
      await seedUser(uuid(72), '+998900072072', recent);
      const oldDate = new Date(Date.now() - 40 * 24 * 3600_000);
      await main.prisma.$executeRawUnsafe(
        `INSERT INTO "telegram_chats" ("id","user_id","telegram_chat_id","telegram_user_id","last_interaction_at","unlinked_at","created_at") VALUES
         ($1::uuid,NULL,840001,840001,$2,NULL,clock_timestamp()),
         ($3::uuid,NULL,840002,840002,clock_timestamp(),NULL,clock_timestamp()),
         ($4::uuid,NULL,840003,840003,clock_timestamp(),$5,clock_timestamp()),
         ($6::uuid,NULL,840004,840004,clock_timestamp(),clock_timestamp(),clock_timestamp()),
         ($7::uuid,$8::uuid,840005,840005,$9,NULL,clock_timestamp()),
         ($10::uuid,$11::uuid,840006,840006,clock_timestamp(),NULL,clock_timestamp()),
         ($12::uuid,$13::uuid,840007,840007,clock_timestamp(),NULL,clock_timestamp())`,
        uuid(80), oldDate,
        uuid(81),
        uuid(82), old,
        uuid(83),
        uuid(84), uuid(70), old,
        uuid(85), uuid(71), uuid(86), uuid(72),
      );
      const deleted = await main.chat.cleanupExpiredChats();
      expect([...deleted].sort()).toEqual([uuid(80), uuid(82), uuid(85)].sort());
      expect(await main.chat.cleanupExpiredChats()).toEqual([]);
      const remaining = await main.prisma.$queryRawUnsafe<{ id: string }[]>(
        'SELECT "id"::text AS id FROM "telegram_chats" ORDER BY "telegram_chat_id"',
      );
      expect(remaining.map((r) => r.id)).toEqual([uuid(81), uuid(83), uuid(84), uuid(86)]);
    });

    it('skips locked chat rows, respects concurrent interaction changes, and is idempotent', async () => {
      const oldDate = new Date(Date.now() - 40 * 24 * 3600_000);
      await main.prisma.$executeRawUnsafe(
        `INSERT INTO "telegram_chats" ("id","telegram_chat_id","telegram_user_id","last_interaction_at","created_at") VALUES
         ($1::uuid,840101,840101,$2,clock_timestamp()),
         ($3::uuid,840102,840102,$4,clock_timestamp())`,
        uuid(90), oldDate,
        uuid(91), oldDate,
      );
      let release!: () => void;
      let locked!: () => void;
      const releasePromise = new Promise<void>((resolve) => { release = resolve; });
      const lockedPromise = new Promise<void>((resolve) => { locked = resolve; });
      const txPromise = main.prisma.$transaction(async (tx) => {
        await tx.$queryRawUnsafe(
          'SELECT "id" FROM "telegram_chats" WHERE "id" = $1::uuid FOR UPDATE',
          uuid(90),
        );
        await tx.$executeRawUnsafe(
          'UPDATE "telegram_chats" SET "last_interaction_at" = clock_timestamp() WHERE "id" = $1::uuid',
          uuid(90),
        );
        locked();
        await releasePromise;
      });
      await lockedPromise;
      const deleted = await clientB.chat.cleanupExpiredChats();
      expect(deleted).toEqual([uuid(91)]);
      release();
      await txPromise;
      expect(await main.chat.cleanupExpiredChats()).toEqual([]);
      const remaining = await main.chat.findByTelegramChatId(840101);
      expect(remaining).not.toBeNull();
    });

    it('skips locked terminal inbox rows and deletes them on a later cleanup', async () => {
      const old = new Date(Date.now() - 40 * 24 * 3600_000);
      await seedInboxRaw({ id: uuid(95), updateId: 6001n, status: 'processed', terminalAt: old });
      await seedInboxRaw({ id: uuid(96), updateId: 6002n, status: 'processed', terminalAt: old });
      let release!: () => void;
      let locked!: () => void;
      const releasePromise = new Promise<void>((resolve) => { release = resolve; });
      const lockedPromise = new Promise<void>((resolve) => { locked = resolve; });
      const txPromise = main.prisma.$transaction(async (tx) => {
        await tx.$queryRawUnsafe(
          'SELECT "id" FROM "telegram_webhook_updates" WHERE "id" = $1::uuid FOR UPDATE',
          uuid(95),
        );
        locked();
        await releasePromise;
      });
      await lockedPromise;
      const deleted = await clientB.inbox.cleanupTerminal();
      expect(deleted).toEqual([uuid(96)]);
      release();
      await txPromise;
      expect(await main.inbox.cleanupTerminal()).toEqual([uuid(95)]);
      expect(await main.inbox.cleanupTerminal()).toEqual([]);
    });
  });
});
