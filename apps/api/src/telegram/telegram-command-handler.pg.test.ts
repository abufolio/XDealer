import { validateStoredEvent } from './telegram-worker-event.js';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { describe, beforeAll, afterAll, beforeEach, it, expect } from 'vitest';

import { TelegramChatRepository } from './telegram-chat.repository.js';
import { TelegramInboxRepository } from './telegram-inbox.repository.js';
import { TelegramWorkerService } from './telegram-worker.service.js';
import { createTelegramCommandHandler } from './telegram-command-handler.js';
import type { TelegramBotApiTransport } from './telegram.types.js';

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

describe('Telegram Phase 1B.5B command handler PostgreSQL integration', () => {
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

  async function seed(updateId: number, eventType: string, chatId = 910001, payload: Record<string, unknown> = { kind: 'command', command: 'start' }) {
    await main.inbox.acceptUpdate({
      updateId,
      updateType: eventType.startsWith('callback') ? 'callback_query' : 'message',
      schemaVersion: 1,
      eventType,
      telegramUserId: chatId,
      chatId,
      payload: eventType.startsWith('callback')
        ? { ...(payload as object), callbackQueryId: (payload as { callbackQueryId?: string }).callbackQueryId ?? `cb-${updateId}` }
        : payload,
    } as never);
  }

  it('first start creates chat and returns welcome', async () => {
    await seed(5001, 'command.start', 910001);
    const transportCalls: string[] = [];
    const transport: TelegramBotApiTransport = {
      async sendMessage(req) {
        transportCalls.push(req.text);
        return { outcome: 'message_sent', messageId: 1 };
      },
      async answerCallbackQuery() {
        return { outcome: 'callback_answered' };
      },
    };
    const handler = createTelegramCommandHandler(workerClient.chat);
    const worker = new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
      workerId: 'worker-cmd',
      handler,
      transport,
      jitter: () => 0,
    });
    const result = await worker.runOnce();
    expect(result.kind).toBe('processed');
    expect(transportCalls).toEqual([expect.stringContaining('выберите язык')]);
    const chat = await main.chat.findByTelegramChatId(910001);
    expect(chat?.botStartedAt).toBeInstanceOf(Date);
    expect(chat?.language).toBeNull();
  });

  it('repeated start preserves first bot_started_at', async () => {
    await seed(5002, 'command.start', 910002);
    const handler = createTelegramCommandHandler(workerClient.chat);
    const worker = new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
      workerId: 'worker-cmd',
      handler,
      jitter: () => 0,
    });
    expect((await worker.runOnce()).kind).toBe('processed');
    const first = await main.chat.findByTelegramChatId(910002);
    expect(first?.botStartedAt).toBeInstanceOf(Date);
    const firstStarted = first?.botStartedAt?.getTime();

    // second start
    await seed(5003, 'command.start', 910002);
    const worker2 = new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
      workerId: 'worker-cmd',
      handler,
      jitter: () => 0,
    });
    expect((await worker2.runOnce()).kind).toBe('processed');
    const second = await main.chat.findByTelegramChatId(910002);
    expect(second?.botStartedAt?.getTime()).toBe(firstStarted);
  });

  it('help before start does not set bot_started_at', async () => {
    await seed(5004, 'command.help', 910003, { kind: 'command', command: 'help' });
    const handler = createTelegramCommandHandler(workerClient.chat);
    const worker = new TelegramWorkerService(workerClient.inbox, workerClient.chat, {
      workerId: 'worker-cmd',
      handler,
      jitter: () => 0,
    });
    const result = await worker.runOnce();
    expect(result.kind).toBe('processed');
    const chat = await main.chat.findByTelegramChatId(910003);
    expect(chat).not.toBeNull();
    expect(chat?.botStartedAt).toBeNull();
  });

  it('language callback changes language', async () => {
    // start first
    await seed(5005, 'command.start', 910004);
    const handler = createTelegramCommandHandler(workerClient.chat);
    const w1 = new TelegramWorkerService(workerClient.inbox, workerClient.chat, { workerId: 'worker-cmd', handler, jitter: () => 0 });
    await w1.runOnce();

    // language callback uz-Latn
    await main.inbox.acceptUpdate({
      updateId: 5006,
      updateType: 'callback_query',
      schemaVersion: 1,
      eventType: 'callback.language',
      telegramUserId: 910004,
      chatId: 910004,
      payload: { kind: 'language_callback', language: 'uz-Latn', callbackQueryId: 'cb-5006' },
    } as never);

    const transport: TelegramBotApiTransport = {
      async sendMessage() { return { outcome: 'message_sent', messageId: 2 }; },
      async answerCallbackQuery() { return { outcome: 'callback_answered' }; },
    };
    const w2 = new TelegramWorkerService(workerClient.inbox, workerClient.chat, { workerId: 'worker-cmd', handler, transport, jitter: () => 0 });
    const result = await w2.runOnce();
    expect(result.kind).toBe('processed');
    const chat = await main.chat.findByTelegramChatId(910004);
    expect(chat?.language).toBe('uz-Latn');
  });

  it('stale language callback does not overwrite newer language', async () => {
    await seed(5007, 'command.start', 910005);
    const handler = createTelegramCommandHandler(workerClient.chat);
    const w0 = new TelegramWorkerService(workerClient.inbox, workerClient.chat, { workerId: 'worker-cmd', handler, jitter: () => 0 });
    await w0.runOnce();

    // first language callback older update id
    await main.inbox.acceptUpdate({
      updateId: 5008,
      updateType: 'callback_query',
      schemaVersion: 1,
      eventType: 'callback.language',
      telegramUserId: 910005,
      chatId: 910005,
      payload: { kind: 'language_callback', language: 'uz-Latn', callbackQueryId: 'cb-5008' },
    } as never);
    const older = await main.inbox.claimNext('delayed');
    if (!older || older.updateId !== 5008n) throw new Error('expected older callback');
    // newer language callback
    await main.inbox.acceptUpdate({
      updateId: 5009,
      updateType: 'callback_query',
      schemaVersion: 1,
      eventType: 'callback.language',
      telegramUserId: 910005,
      chatId: 910005,
      payload: { kind: 'language_callback', language: 'ru', callbackQueryId: 'cb-5009' },
    } as never);

    // Hold the older claim while the newer preference commits.
    const worker = new TelegramWorkerService(workerClient.inbox, workerClient.chat, { handler });
    expect((await worker.runOnce()).kind).toBe('processed');
    const reply = await main.inbox.completeWithDomain(
      { id: older.id, leaseOwner: 'delayed', fencingToken: older.fencingToken },
      (tx, source) => handler(tx, source, validateStoredEvent(older)),
    );
    expect(reply?.replyPlan).toMatchObject({
      kind: 'answerCallbackQuery', callback: { callbackQueryId: 'cb-5008', text: 'Запрос устарел.' },
    });
    const chat = await main.chat.findByTelegramChatId(910005);
    // final language should be ru (newer) not overwritten by stale
    expect(chat?.language).toBe('ru');
  });

  it('linking disabled event ignored', async () => {
    await main.inbox.acceptUpdate({
      updateId: 5010,
      updateType: 'message',
      schemaVersion: 1,
      eventType: 'command.start.link',
      telegramUserId: 910006,
      chatId: 910006,
      payload: { kind: 'start_link', challengeTokenHash: 'b'.repeat(64) },
    } as never);
    const handler = createTelegramCommandHandler(workerClient.chat);
    const worker = new TelegramWorkerService(workerClient.inbox, workerClient.chat, { workerId: 'worker-cmd', handler, jitter: () => 0 });
    const result = await worker.runOnce();
    expect(result.kind).toBe('ignored');
    if (result.kind === 'ignored') expect(result.reason).toBe('linking_disabled');
  });
});
