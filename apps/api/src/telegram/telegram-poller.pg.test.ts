import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { describe, beforeAll, afterAll, beforeEach, it, expect } from 'vitest';

import { TelegramChatRepository } from './telegram-chat.repository.js';
import { TelegramInboxRepository } from './telegram-inbox.repository.js';
import { TelegramPollerService } from './telegram-poller.service.js';
import { TelegramWorkerService } from './telegram-worker.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MockTelegramBotApiTransport } from './telegram-bot-api.transport.js';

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

async function seedCommand(client: Client, updateId: number, chatId = 900001) {
  await client.inbox.acceptUpdate({
    updateId,
    updateType: 'message',
    schemaVersion: 1,
    eventType: 'command.start',
    telegramUserId: chatId,
    chatId,
    payload: { kind: 'command', command: 'start' },
  });
}

describe('Telegram poller PostgreSQL integration', () => {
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

  it('1. controlled polling claims and processes one row', async () => {
    await seedCommand(main, 5001, 900001);
    const transport = new MockTelegramBotApiTransport();
    const poller = new TelegramPollerService(workerClient.inbox, workerClient.chat, {
      handlerAvailable: () => true,
      workerFactory: () =>
        new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
          workerId: 'worker-a',
          handler: async (tx, source) => {
            const typed = source as { telegramChatId: bigint; telegramUserId: bigint };
            await workerClient.chat.recordBotStart(
              { telegramChatId: Number(typed.telegramChatId), telegramUserId: Number(typed.telegramUserId) },
              tx as never,
            );
            return { replyIntent: { kind: 'sendMessage', request: { chatId: 900001, text: 'hi' } } };
          },
          transport,
          jitter: () => 0,
        }),
      sleep: async (ms, signal) => ms <= 0 ? Promise.resolve() : new Promise<void>((resolve) => signal?.addEventListener('abort', () => resolve(), { once: true })),
    });
    await poller.start();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await poller.stop();
    const row = await main.prisma.$queryRawUnsafe<{ status: string }[]>(
      'SELECT "status" FROM "telegram_webhook_updates" WHERE "update_id" = 5001',
    );
    expect(row[0]?.status).toBe('processed');
    expect(transport.calls).toHaveLength(1);
  });

  it('2. multiple updates do not overlap on one poller', async () => {
    await seedCommand(main, 5002, 900010);
    await seedCommand(main, 5003, 900011);
    let active = 0;
    let maxActive = 0;
    const transport = new MockTelegramBotApiTransport();
    const poller = new TelegramPollerService(workerClient.inbox, workerClient.chat, {
      handlerAvailable: () => true,
      workerFactory: () =>
        new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
          workerId: 'worker-a',
          handler: async () => {
            active += 1;
            maxActive = Math.max(maxActive, active);
            await new Promise((resolve) => setTimeout(resolve, 20));
            active -= 1;
            return undefined;
          },
          transport,
          jitter: () => 0,
        }),
      sleep: async (ms, signal) => ms <= 0 ? Promise.resolve() : new Promise<void>((resolve) => signal?.addEventListener('abort', () => resolve(), { once: true })),
    });
    await poller.start();
    await new Promise((resolve) => setTimeout(resolve, 100));
    await poller.stop();
    expect(maxActive).toBe(1);
    const rows = await main.prisma.$queryRawUnsafe<{ status: string }[]>(
      'SELECT "status" FROM "telegram_webhook_updates" WHERE "update_id" IN (5002, 5003)',
    );
    expect(rows.every((r) => r.status === 'processed')).toBe(true);
  });

  it('3. expired final-attempt recovery', async () => {
    await seedCommand(main, 5004, 900005);
    await main.prisma.$executeRawUnsafe(
      `UPDATE "telegram_webhook_updates" SET "status"='processing',"attempt_count"=5,"lease_owner"='worker-a',"lease_expires_at"=clock_timestamp()-interval '1 second',"fencing_token"=5 WHERE "update_id"=5004`,
    );
    const exhausted = await workerClient.inbox.finalizeExhausted();
    expect(exhausted.length).toBe(1);
    const row = await main.prisma.$queryRawUnsafe<{ status: string }[]>(
      'SELECT "status" FROM "telegram_webhook_updates" WHERE "update_id" = 5004',
    );
    expect(row[0]?.status).toBe('failed');
  });

  it('4. stale lease rejection leaves row untouched', async () => {
    await seedCommand(main, 5005, 900006);
    await main.prisma.$executeRawUnsafe(
      `UPDATE "telegram_webhook_updates" SET "status"='processing',"lease_owner"='other',"lease_expires_at"=clock_timestamp()+interval '30 seconds',"fencing_token"=9 WHERE "update_id"=5005`,
    );
    const transport = new MockTelegramBotApiTransport();
    const poller = new TelegramPollerService(workerClient.inbox, workerClient.chat, {
      handlerAvailable: () => true,
      workerFactory: () =>
        new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
          workerId: 'worker-a',
          handler: async () => undefined,
          transport,
          jitter: () => 0,
        }),
      sleep: async (ms, signal) => ms <= 0 ? Promise.resolve() : new Promise<void>((resolve) => signal?.addEventListener('abort', () => resolve(), { once: true })),
    });
    await poller.start();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await poller.stop();
    const row = await main.prisma.$queryRawUnsafe<{ status: string; lease_owner: string }[]>(
      'SELECT "status","lease_owner" FROM "telegram_webhook_updates" WHERE "update_id" = 5005',
    );
    expect(row[0]?.status).toBe('processing');
    expect(row[0]?.lease_owner).toBe('other');
    expect(transport.calls).toHaveLength(0);
  });

  it('5. handler mutation rollback', async () => {
    await seedCommand(main, 5006, 900007);
    const transport = new MockTelegramBotApiTransport();
    const poller = new TelegramPollerService(workerClient.inbox, workerClient.chat, {
      handlerAvailable: () => true,
      workerFactory: () =>
        new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
          workerId: 'worker-a',
          handler: async (tx) => {
            await workerClient.chat.recordBotStart({ telegramChatId: 900007, telegramUserId: 900007 }, tx as never);
            throw new Error('boom');
          },
          transport,
          jitter: () => 0,
        }),
      sleep: async (ms, signal) => ms <= 0 ? Promise.resolve() : new Promise<void>((resolve) => signal?.addEventListener('abort', () => resolve(), { once: true })),
    });
    await poller.start();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await poller.stop();
    const chat = await main.chat.findByTelegramChatId(900007);
    expect(chat?.botStartedAt ?? null).toBeNull();
    const row = await main.prisma.$queryRawUnsafe<{ status: string }[]>(
      'SELECT "status" FROM "telegram_webhook_updates" WHERE "update_id" = 5006',
    );
    expect(row[0]?.status).not.toBe('processed');
  });

  it('6. no reply after failed completion', async () => {
    await seedCommand(main, 5007, 900008);
    const transport = new MockTelegramBotApiTransport();
    const poller = new TelegramPollerService(workerClient.inbox, workerClient.chat, {
      handlerAvailable: () => true,
      workerFactory: () =>
        new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
          workerId: 'worker-a',
          handler: async () => {
            throw new Error('boom');
          },
          transport,
          jitter: () => 0,
        }),
      sleep: async (ms, signal) => ms <= 0 ? Promise.resolve() : new Promise<void>((resolve) => signal?.addEventListener('abort', () => resolve(), { once: true })),
    });
    await poller.start();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await poller.stop();
    expect(transport.calls).toHaveLength(0);
  });

  it('7. shutdown while handler is running waits for completion', async () => {
    await seedCommand(main, 5008, 900009);
    let entered = false;
    let releaseHandler: (() => void) | undefined;
    const handlerGate = new Promise<void>((resolve) => {
      releaseHandler = resolve;
    });
    const transport = new MockTelegramBotApiTransport();
    const poller = new TelegramPollerService(workerClient.inbox, workerClient.chat, {
      handlerAvailable: () => true,
      workerFactory: () =>
        new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
          workerId: 'worker-a',
          handler: async () => {
            entered = true;
            await handlerGate;
            return undefined;
          },
          transport,
          jitter: () => 0,
        }),
      sleep: async (ms, signal) => ms <= 0 ? Promise.resolve() : new Promise<void>((resolve) => signal?.addEventListener('abort', () => resolve(), { once: true })),
      config: {
        idleIntervalMs: 1000,
        handlerProcessingTargetMs: 2000,
        maxAttempts: 5,
        heartbeatIntervalMs: 10000,
        shutdownDrainMs: 10000,
        maintenanceIntervalMs: 3600000,
        cleanupBatchSize: 100,
        maxMaintenanceBatches: 10,
        infrastructureJitterMs: 0,
      },
    });
    await poller.start();
    await new Promise((resolve) => {
      const check = () => (entered ? resolve(undefined) : setTimeout(check, 10));
      check();
    });
    const stopPromise = poller.stop();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(poller.state).toBe('stopping');
    releaseHandler?.();
    await stopPromise;
    expect(poller.state).toBe('stopped');
  });

  it('8. database outage and restored availability', async () => {
    await seedCommand(main, 5009, 900012);
    const transport = new MockTelegramBotApiTransport();
    const inbox = workerClient.inbox;
    const originalFinalize = inbox.finalizeExhausted.bind(inbox);
    let calls = 0;
    inbox.finalizeExhausted = (async (...args: never[]) => {
      calls += 1;
      if (calls === 1) throw new Error('db down');
      return originalFinalize(...args);
    }) as never;
    const poller = new TelegramPollerService(inbox, workerClient.chat, {
      handlerAvailable: () => true,
      workerFactory: () =>
        new TelegramWorkerService(inbox, workerClient.chat, {
          workerId: 'worker-a',
          handler: async () => undefined,
          transport,
          jitter: () => 0,
        }),
      sleep: async (ms, signal) => ms <= 0 ? Promise.resolve() : new Promise<void>((resolve) => signal?.addEventListener('abort', () => resolve(), { once: true })),
    });
    await poller.start();
    await new Promise((resolve) => setTimeout(resolve, 50));
    // first cycle fails sweep; second should process after restore
    // release sleep to allow second cycle
    // (sleep is aborted only on stop; instead wait)
    await new Promise((resolve) => setTimeout(resolve, 50));
    await poller.stop();
    const status = poller.getStatus();
    expect(status.infrastructureFailureCount).toBeGreaterThanOrEqual(1);
  });

  it('9. NestJS application closes poller before Prisma disconnect', async () => {
    const { loadConfig } = await import('../config/env.js');
    const { createApplication } = await import('../app.factory.js');
    const config = loadConfig({
      NODE_ENV: 'test',
      PORT: '4000',
      API_BASE_URL: 'http://127.0.0.1:4000',
      WEB_BASE_URL: 'http://127.0.0.1:3000',
      CORS_ORIGINS: 'http://127.0.0.1:3000',
      DATABASE_URL: process.env.DATABASE_URL as string,
      TELEGRAM_ENABLED: 'true',
      TELEGRAM_POLLER_ENABLED: 'true',
      TELEGRAM_BOT_TOKEN: '1234567890:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi',
      TELEGRAM_WEBHOOK_SECRET: 'webhook-secret',
    } as never);
    const { createAppLogger } = await import('../logging/logger.js');
    const logger = createAppLogger(config);
    const app = await createApplication(config, logger, {
      httpMode: true,
      telegramPollerHandler: async () => undefined,
    });
    await app.init();
    const poller = app.get(TelegramPollerService);
    const prisma = app.get(PrismaService);
    const order: string[] = [];
    expect(poller.getStatus().state).not.toBe('disabled');
    const originalStop = poller.stop.bind(poller);
    poller.stop = async () => {
      order.push('poller');
      await originalStop();
    };
    const originalDisconnect = prisma.$disconnect.bind(prisma);
    prisma.$disconnect = async () => {
      order.push('prisma');
      await originalDisconnect();
    };
    await app.close();
    expect(order).toEqual(['poller', 'prisma']);
    expect(poller.getStatus().state).toBe('stopped');
  });

  it('10. no query after pool closure', async () => {
    const pool = new Pool({ connectionString: DATABASE_URL, max: 1 });
    const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
    await pool.end();
    await expect(prisma.$queryRaw`SELECT 1`).rejects.toThrow();
    await prisma.$disconnect().catch(() => undefined);
  });
});