import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { describe, beforeAll, afterAll, beforeEach, it, expect } from 'vitest';

import { TelegramChatRepository } from './telegram-chat.repository.js';
import { TelegramInboxRepository } from './telegram-inbox.repository.js';
import { TelegramWorkerService } from './telegram-worker.service.js';
import { TelegramWorkerRetryableError, TelegramWorkerPermanentError } from './telegram-failure-classifier.js';

const DATABASE_URL = process.env.DATABASE_URL ?? '';
if (DATABASE_URL.length === 0) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

function makeClient(): PrismaClient {
  const pool = new Pool({ connectionString: DATABASE_URL, max: 4 });
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

type Client = { prisma: PrismaClient; inbox: TelegramInboxRepository; chat: TelegramChatRepository };
function makeRepositories(): Client {
  const prisma = makeClient();
  return {
    prisma,
    inbox: new TelegramInboxRepository(prisma as never),
    chat: new TelegramChatRepository(prisma as never),
  };
}



describe('Telegram Phase 1B.4A worker PostgreSQL integration', () => {
  let main: Client;
  let workerClient: Client;

  beforeAll(() => {
    main = makeRepositories();
    workerClient = makeRepositories();
  });

  afterAll(async () => {
    await main.prisma.$disconnect();
    await workerClient.prisma.$disconnect();
  });

  beforeEach(async () => {
    await main.prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "telegram_webhook_updates", "telegram_chats", "users" CASCADE',
    );
  });

  async function seedCommand(updateId: number, chatId = 900001) {
    await main.inbox.acceptUpdate({
      updateId,
      updateType: 'message',
      schemaVersion: 1,
      eventType: 'command.start',
      telegramUserId: chatId,
      chatId,
      payload: { kind: 'command', command: 'start' },
    });
  }

  async function seedStartLink(updateId: number, chatId = 900002) {
    await main.inbox.acceptUpdate({
      updateId,
      updateType: 'message',
      schemaVersion: 1,
      eventType: 'command.start.link',
      telegramUserId: chatId,
      chatId,
      payload: { kind: 'start_link', challengeTokenHash: 'b'.repeat(64) },
    });
  }

  it('rolls back domain work and schedules one fenced retry on a real statement timeout', async () => {
    await seedCommand(4090, 900090);
    const worker = new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
      workerId: 'timeout-worker',
      jitter: () => 0,
      handler: async tx => {
        await workerClient.chat.recordBotStart({ telegramChatId: 900090, telegramUserId: 900090 }, tx);
        // Only this test transaction has a shortened server-side statement deadline.
        await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '50ms'");
        await tx.$executeRawUnsafe('SELECT pg_sleep(1)');
      },
    });
    expect(await worker.runOnce()).toEqual({ kind: 'retry_scheduled', delaySeconds: 2 });
    expect(await main.chat.findByTelegramChatId(900090)).toBeNull();
    const rows = await main.prisma.$queryRaw`
      SELECT status, attempt_count, next_attempt_at, last_error_code, lease_owner, terminal_at
      FROM telegram_webhook_updates WHERE update_id = 4090`;
    expect(rows).toEqual([{
      status: 'received', attempt_count: 1, next_attempt_at: expect.any(Date),
      last_error_code: 'telegram_processing_failed', lease_owner: null, terminal_at: null,
    }]);
  });

  it('1. successful processing commits domain mutation and processed inbox state together', async () => {
    await seedCommand(4001, 900001);
    const handler = async (_tx: unknown, source: unknown) => {
      const typed = source as { telegramChatId: bigint; telegramUserId: bigint };
      await workerClient.chat.recordBotStart(
        { telegramChatId: Number(typed.telegramChatId), telegramUserId: Number(typed.telegramUserId) },
        _tx as never,
      );
    };
    const worker = new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
      workerId: 'worker-a',
      handler: handler as never,
      jitter: () => 0,
    });
    const result = await worker.runOnce();
    expect(result.kind).toBe('processed');
    const chat = await main.chat.findByTelegramChatId(900001);
    expect(chat?.botStartedAt).toBeInstanceOf(Date);
    const row = await main.prisma.$queryRawUnsafe<{ status: string }[]>(
      'SELECT "status" FROM "telegram_webhook_updates" WHERE "update_id" = 4001',
    );
    expect(row[0]?.status).toBe('processed');
  });

  it('2. handler failure after domain write rolls back the write', async () => {
    await seedCommand(4002, 900002);
    const handler = async (_tx: unknown) => {
      await workerClient.chat.recordBotStart({ telegramChatId: 900002, telegramUserId: 900002 }, _tx as never);
      throw new Error('boom');
    };
    const worker = new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
      workerId: 'worker-a',
      handler: handler as never,
      jitter: () => 0,
    });
    const result = await worker.runOnce();
    expect(result.kind).toBe('failed');
    const chat = await main.chat.findByTelegramChatId(900002);
    expect(chat?.botStartedAt ?? null).toBeNull();
  });

  it('3. retry result does not accidentally produce processed state', async () => {
    await seedCommand(4003, 900003);
    const handler = async () => {
      throw new TelegramWorkerRetryableError('transient_failure');
    };
    const worker = new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
      workerId: 'worker-a',
      handler: handler as never,
      jitter: () => 0,
    });
    const result = await worker.runOnce();
    expect(result.kind).toBe('retry_scheduled');
    const row = await main.prisma.$queryRawUnsafe<{ status: string }[]>(
      'SELECT "status" FROM "telegram_webhook_updates" WHERE "update_id" = 4003',
    );
    expect(row[0]?.status).toBe('received');
  });

  it('4 & 5. retry scheduling preserves attempt count and next_attempt_at', async () => {
    await seedCommand(4004, 900004);
    const handler = async () => {
      throw new TelegramWorkerRetryableError('transient_failure');
    };
    const worker = new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
      workerId: 'worker-a',
      handler: handler as never,
      jitter: () => 0,
    });
    const result = await worker.runOnce();
    expect(result.kind).toBe('retry_scheduled');
    if (result.kind === 'retry_scheduled') {
      expect(result.delaySeconds).toBe(2);
    }
    const row = await main.prisma.$queryRawUnsafe<{ attempt_count: number; next_attempt_at: Date }[]>(
      'SELECT "attempt_count", "next_attempt_at" FROM "telegram_webhook_updates" WHERE "update_id" = 4004',
    );
    expect(row[0]?.attempt_count).toBe(1);
    expect(row[0]?.next_attempt_at).toBeInstanceOf(Date);
  });

  it('expired final attempt is swept to failed', async () => {
    await seedCommand(4005, 900005);
    await main.prisma.$executeRawUnsafe(
      `UPDATE "telegram_webhook_updates" SET "status"='processing',"attempt_count"=5,"lease_owner"='worker-a',"lease_expires_at"=clock_timestamp()-interval '1 second',"fencing_token"=5 WHERE "update_id"=4005`,
    );
    const exhausted = await workerClient.inbox.finalizeExhausted();
    expect(exhausted.length).toBe(1);
    const row = await main.prisma.$queryRawUnsafe<{ status: string }[]>(
      'SELECT "status" FROM "telegram_webhook_updates" WHERE "update_id" = 4005',
    );
    expect(row[0]?.status).toBe('failed');
  });

  it('8. linking-disabled event becomes ignored', async () => {
    await seedStartLink(4006, 900006);
    const worker = new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
      workerId: 'worker-a',
      handler: async () => undefined,
      jitter: () => 0,
    });
    const result = await worker.runOnce();
    expect(result.kind).toBe('ignored');
    if (result.kind === 'ignored') {
      expect(result.reason).toBe('linking_disabled');
    }
    const row = await main.prisma.$queryRawUnsafe<{ status: string; reason_code: string }[]>(
      'SELECT "status","reason_code" FROM "telegram_webhook_updates" WHERE "update_id" = 4006',
    );
    expect(row[0]?.status).toBe('ignored');
    expect(row[0]?.reason_code).toBe('linking_disabled');
  });

  it('9. two independent workers cannot process the same claimed row', async () => {
    await seedCommand(4007, 900007);
    let enter!: () => void;
    let release!: () => void;
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    const first = new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
      workerId: 'worker-a',
      handler: async () => { enter(); await gate; },
    }).runOnce();
    const second = new TelegramWorkerService(main.inbox, main.chat, {
      workerId: 'worker-b', handler: async () => undefined,
    });
    try {
      await Promise.race([entered, first.then(() => { throw new Error('first worker never entered'); })]);
      expect((await second.runOnce()).kind).toBe('idle');
    } finally {
      release();
      expect((await first).kind).toBe('processed');
    }
  });

  it('10. domain rollback precedes fenced retry scheduling (retryable)', async () => {
    await seedCommand(4008, 900008);
    const handler = async (_tx: unknown) => {
      await workerClient.chat.recordBotStart({ telegramChatId: 900008, telegramUserId: 900008 }, _tx as never);
      throw new TelegramWorkerRetryableError('transient_failure');
    };
    const worker = new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
      workerId: 'worker-a',
      handler: handler as never,
      jitter: () => 0,
    });
    const result = await worker.runOnce();
    expect(result.kind).toBe('retry_scheduled');
    const chat = await main.chat.findByTelegramChatId(900008);
    expect(chat?.botStartedAt ?? null).toBeNull();
  });

  it('11 & 12. post-commit transport failure leaves row processed; transport not invoked on failure', async () => {
    const transportCalls: number[] = [];
    await seedCommand(4009, 900009);
    const worker = new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
      workerId: 'worker-a',
      handler: async () => undefined,
      jitter: () => 0,
      postCommitReply: async () => {
        transportCalls.push(1);
        throw new Error('reply failed');
      },
    });
    const result = await worker.runOnce();
    expect(result.kind).toBe('processed');
    const row = await main.prisma.$queryRawUnsafe<{ status: string }[]>(
      'SELECT "status" FROM "telegram_webhook_updates" WHERE "update_id" = 4009',
    );
    expect(row[0]?.status).toBe('processed');
    expect(transportCalls).toHaveLength(1);

    // failure case: no post-commit reply
    await seedCommand(4010, 900010);
    const worker2 = new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
      workerId: 'worker-a',
      handler: async () => {
        throw new TelegramWorkerPermanentError('permanent_failure');
      },
      jitter: () => 0,
      postCommitReply: async () => {
        transportCalls.push(2);
      },
    });
    const r2 = await worker2.runOnce();
    expect(r2.kind).toBe('failed');
    expect(transportCalls).toHaveLength(1);
  });

  it('13. command persistence uses the exact normalized payload', async () => {
    await seedCommand(4011, 900011);
    const row = await main.prisma.$queryRawUnsafe<{ payload: string }[]>(
      'SELECT "payload"::text AS payload FROM "telegram_webhook_updates" WHERE "update_id" = 4011',
    );
    expect(JSON.parse(row[0]?.payload ?? 'null')).toEqual({ kind: 'command', command: 'start' });
  });

  it('14. permanent failure becomes failed', async () => {
    await seedCommand(4012, 900012);
    const worker = new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
      workerId: 'worker-a',
      handler: async () => {
        throw new TelegramWorkerPermanentError('permanent_failure');
      },
      jitter: () => 0,
    });
    const result = await worker.runOnce();
    expect(result.kind).toBe('failed');
    if (result.kind === 'failed') {
      expect(result.errorCode).toBe('permanent_failure');
    }
  });
});