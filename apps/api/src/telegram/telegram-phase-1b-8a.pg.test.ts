import 'reflect-metadata';

import { PrismaService } from '../prisma/prisma.service.js';
import { FetchTelegramBotApiTransport } from './telegram-fetch.transport.js';
import { TelegramInboxRepository } from './telegram-inbox.repository.js';
import { TelegramChatRepository } from './telegram-chat.repository.js';
import { TelegramWorkerService } from './telegram-worker.service.js';
import { MockTelegramBotApiTransport } from './telegram-bot-api.transport.js';
import { createTelegramCommandHandler } from './telegram-command-handler.js';
import { TelegramPollerService } from './telegram-poller.service.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApplication } from '../app.factory.js';
import { loadConfig, validateConfig } from '../config/env.js';
import { createAppLogger } from '../logging/logger.js';

const DATABASE_URL = process.env.DATABASE_URL ?? '';
if (DATABASE_URL.length === 0) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

const ENV: Record<string, string> = {
  NODE_ENV: 'development',
  PORT: '4000',
  API_BASE_URL: 'http://localhost:4000',
  WEB_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL,
  TELEGRAM_ENABLED: 'true',
  TELEGRAM_BOT_TOKEN: '123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  TELEGRAM_WEBHOOK_SECRET: 'synthetic_webhook_secret_A1',
};

const SECRET = ENV.TELEGRAM_WEBHOOK_SECRET;
const OWNER = 42008;
const OTHER = 42009;
const chat = { id: OWNER, type: 'private' };
const from = { id: OWNER, is_bot: false };
const command = (text = '/start') => ({ message: { chat, from, text } });
const callback = {
  callback_query: {
    id: 'owner-callback', from, data: 'lang:ru',
    message: { chat, from: { id: 99, is_bot: true } },
  },
};

describe('Phase 1B.8A owner isolation on disposable PostgreSQL', () => {
  let app: Awaited<ReturnType<typeof createApplication>>;
  let db: PrismaService;
  let inbox: TelegramInboxRepository;
  let chats: TelegramChatRepository;
  let base: string;
  let transport: MockTelegramBotApiTransport;

  beforeAll(async () => {
    const config = loadConfig({ ...ENV, TELEGRAM_OWNER_USER_ID: String(OWNER) });
    app = await createApplication(config, createAppLogger(config), { testMode: true });
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
    db = app.get(PrismaService);
    inbox = app.get(TelegramInboxRepository);
    chats = app.get(TelegramChatRepository);
  });

  afterAll(async () => { await app?.close(); });

  beforeEach(async () => {
    // Same exclusive disposable database contract as telegram-webhook.pg.test.ts.
    await db.$executeRaw`TRUNCATE TABLE "telegram_webhook_updates", "telegram_chats"`;
    transport = new MockTelegramBotApiTransport();
  });

  async function submit(update: object = command()) {
    const response = await fetch(base + '/api/v1/telegram/webhook', {
      method: 'POST', redirect: 'error',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
      body: JSON.stringify({ update_id: 8801, ...update }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  }

  const row = () => db.telegramWebhookUpdate.findUniqueOrThrow({ where: { updateId: 8801n } });
  function worker(ownerUserId = OWNER) {
    return new TelegramWorkerService(inbox, chats, {
      ownerUserId, transport, handler: createTelegramCommandHandler(chats),
    });
  }

  it('P01 concurrent owner deliveries produce a single durable event', async () => {
    await Promise.all([submit(), submit()]);
    expect(await db.telegramWebhookUpdate.count()).toBe(1);
    expect(await row()).toMatchObject({ status: 'received', telegramUserId: BigInt(OWNER) });
  });

  it('P02 denies foreign commands, ignored updates and callbacks before persistence', async () => {
    const foreign = { ...from, id: OTHER };
    for (const text of ['/help', '/unknown']) {
      await submit({ message: { text, from: foreign, chat: { ...chat, id: OTHER } } });
    }
    await submit({ callback_query: { ...callback.callback_query, from: foreign } });
    expect(await db.telegramWebhookUpdate.count()).toBe(0);
    expect(await db.telegramChat.count()).toBe(0);
  });

  it('P03 queued foreign events fail under the fence without a chat write', async () => {
    await submit();
    expect(await worker(OTHER).runOnce()).toMatchObject({ kind: 'failed', errorCode: 'telegram_owner_unauthorized' });
    expect(await row()).toMatchObject({ status: 'failed', leaseOwner: null, attemptCount: 1 });
    expect(await db.telegramChat.count()).toBe(0);
    expect(transport.calls).toHaveLength(0);
  });

  it('P04 stale fence cannot complete owner work', async () => {
    await submit();
    const claim = await inbox.claimNext('owner-test');
    if (!claim) throw new Error('Missing owner claim');
    const fence = { id: claim.id, leaseOwner: 'owner-test', fencingToken: claim.fencingToken };
    expect(await inbox.complete({ ...fence, fencingToken: claim.fencingToken + 1n })).toBe(false);
    expect(await inbox.complete(fence)).toBe(true);
  });

  it('P05 unauthorized queued link cannot trigger a disabled-link reply', async () => {
    await submit(command('/start link_' + 'A'.repeat(43)));
    expect((await worker(OTHER).runOnce()).kind).toBe('failed');
    expect(transport.calls).toHaveLength(0);
    expect(await db.telegramChat.count()).toBe(0);
  });

  it('P06 owner change prevents pending language mutation and replay', async () => {
    await submit(callback);
    // Restart with a different owner. Exercise the actual Nest factory and poller wiring.
    const config = loadConfig({
      ...ENV, TELEGRAM_OWNER_USER_ID: String(OTHER), TELEGRAM_POLLER_ENABLED: 'true',
    });
    try {
      const restarted = await createApplication(config, createAppLogger(config), {
        testMode: true, telegramPollerTransport: transport,
      });
      try {
        await restarted.init();
        const poller = restarted.get(TelegramPollerService);
        await vi.waitFor(() => expect(poller.getStatus().failedCount).toBe(1), { timeout: 5000 });
        expect(await row()).toMatchObject({ status: 'failed', lastErrorCode: 'telegram_owner_unauthorized' });
      } finally {
        await restarted.close();
      }
    } finally {
      loadConfig({ ...ENV, TELEGRAM_OWNER_USER_ID: String(OWNER) });
    }
    expect((await worker().runOnce()).kind).toBe('idle');
    expect(await db.telegramChat.count()).toBe(0);
    expect(transport.calls).toHaveLength(0);
  });

  it('P07 refuses a reply addressed to another chat after commit', async () => {
    await submit();
    const service = new TelegramWorkerService(inbox, chats, {
      ownerUserId: OWNER, transport,
      handler: async () => ({ replyPlan: { kind: 'sendMessage', message: { chatId: OTHER, text: 'test' } } }),
    });
    expect((await service.runOnce()).kind).toBe('processed');
    expect(transport.calls).toHaveLength(0);
  });

  it('P08 acknowledges the actual owner callback before sending confirmation', async () => {
    await submit(callback);
    expect((await worker().runOnce()).kind).toBe('processed');
    expect((await chats.findByTelegramChatId(OWNER))?.language).toBe('ru');
    expect(transport.calls).toMatchObject([
      { method: 'answerCallbackQuery', request: { callbackQueryId: 'owner-callback' } },
      { method: 'sendMessage', request: { chatId: OWNER } },
    ]);
  });

  it('P09 cancelling delivery leaves a committed update terminal', async () => {
    await submit();
    let calls = 0;
    let cancelled = false;
    const adapter = new FetchTelegramBotApiTransport({
      botToken: 'synthetic', ownerUserId: OWNER,
      fetch: async (_url, init) => {
        calls++;
        adapter.shutdown();
        cancelled = init?.signal?.aborted === true;
        init?.signal?.throwIfAborted();
        return new Response(null, { status: 500 });
      },
    });
    const service = new TelegramWorkerService(inbox, chats, {
      ownerUserId: OWNER, transport: adapter, handler: createTelegramCommandHandler(chats),
    });
    expect((await service.runOnce()).kind).toBe('processed');
    expect(calls).toBe(1);
    expect(cancelled).toBe(true);
    expect(adapter.activeRequestCount).toBe(0);
    expect(await row()).toMatchObject({ status: 'processed', nextAttemptAt: null });
  });

  it('P10 ambiguous acknowledgement suppresses follow-up and duplicate delivery', async () => {
    await submit(callback);
    transport.enqueueResult({ outcome: 'ambiguous', reasonCode: 'timeout' });
    expect((await worker().runOnce()).kind).toBe('processed');
    await submit(callback);
    expect((await worker().runOnce()).kind).toBe('idle');
    expect(transport.calls).toHaveLength(1);
    expect(await row()).toMatchObject({ status: 'processed', attemptCount: 1 });
  });

  it('P11 default configuration leaves work pending without dispatch', async () => {
    expect(validateConfig(ENV).telegram.liveTransportEnabled).toBe(false);
    await submit();
    expect(await row()).toMatchObject({ status: 'received', attemptCount: 0 });
    expect(await db.telegramChat.count()).toBe(0);
  });

  it('P12 invalid activation cannot alter the queued event', async () => {
    await submit();
    const before = await row();
    expect(() => validateConfig({ ...ENV, TELEGRAM_LIVE_TRANSPORT_ENABLED: 'true' })).toThrow();
    expect(await row()).toEqual(before);
  });

  it('P13 preserves ordinary worker behavior outside owner mode', async () => {
    await submit();
    const service = new TelegramWorkerService(inbox, chats, { transport, handler: createTelegramCommandHandler(chats) });
    expect((await service.runOnce()).kind).toBe('processed');
    expect(await db.telegramChat.count()).toBe(1);
    expect(transport.calls).toHaveLength(1);
  });

  it('P14 uses the existing inbox contract for rate-limited delivery without requeue', async () => {
    await submit();
    transport.enqueueResult({ outcome: 'rate_limited', retryAfterSeconds: 90 });
    expect((await worker().runOnce()).kind).toBe('processed');
    expect(await row()).toMatchObject({ status: 'processed', nextAttemptAt: null, attemptCount: 1 });
    expect((await worker().runOnce()).kind).toBe('idle');
    expect(transport.calls).toHaveLength(1);
  });
});
