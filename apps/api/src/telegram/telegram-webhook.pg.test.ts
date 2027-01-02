import 'reflect-metadata';

import { createHash } from 'node:crypto';
import { TelegramInboxRepository } from './telegram-inbox.repository.js';
import { TelegramChatRepository } from './telegram-chat.repository.js';
import { TelegramWorkerService } from './telegram-worker.service.js';
import { MockTelegramBotApiTransport } from './telegram-bot-api.transport.js';
import { createTelegramCommandHandler } from './telegram-command-handler.js';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createApplication } from '../app.factory.js';
import { loadConfig } from '../config/env.js';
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
const VALID_UPDATE = JSON.stringify({
  update_id: 700,
  message: { from: { id: 42 }, chat: { id: 42, type: 'private' }, text: '/start' },
});
const IGNORED_UPDATE = JSON.stringify({ update_id: 701, edited_message: { text: '/start' } });
const CALLBACK_UPDATE = JSON.stringify({
  update_id: 702,
  callback_query: {
    id: 'cb-702',
    from: { id: 42 },
    message: { chat: { id: 42, type: 'private' } },
    data: 'lang:ru',
  },
});

function makePrisma(): PrismaClient {
  const pool = new Pool({ connectionString: DATABASE_URL, max: 4 });
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

let prisma: PrismaClient;

describe('telegram webhook PostgreSQL integration', () => {
  let app: Awaited<ReturnType<typeof createApplication>>;
  let base = '';

  beforeAll(async () => {
    prisma = makePrisma();
    const config = loadConfig(ENV);
    const logger = createAppLogger(config);
    app = await createApplication(config, logger, { testMode: true });
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    if (typeof address !== 'object' || address === null) {
      throw new Error('expected bound address');
    }
    base = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "telegram_webhook_updates", "telegram_chats" CASCADE');
  });

  async function countRows(updateId?: number): Promise<number> {
    if (updateId === undefined) {
      const r = await prisma.$queryRaw<{ c: bigint }[]>`SELECT count(*)::bigint AS c FROM "telegram_webhook_updates"`;
      return Number(r[0]!.c);
    }
    const r = await prisma.$queryRaw<{ c: bigint }[]>`SELECT count(*)::bigint AS c FROM "telegram_webhook_updates" WHERE "update_id" = ${BigInt(updateId)}`;
    return Number(r[0]!.c);
  }

  async function getRow(updateId: number) {
    const rows = await prisma.$queryRaw<Record<string, unknown>[]>`SELECT * FROM "telegram_webhook_updates" WHERE "update_id" = ${BigInt(updateId)}`;
    return rows[0]!;
  }

  it('1. valid command creates exactly one received row', async () => {
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
      body: VALID_UPDATE,
    });
    expect(response.status).toBe(200);
    expect(await countRows(700)).toBe(1);
    const row = await getRow(700);
    expect(row.status).toBe('received');
  });

  it('2. valid ignored update creates one terminal ignored row', async () => {
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
      body: IGNORED_UPDATE,
    });
    expect(response.status).toBe(200);
    expect(await countRows(701)).toBe(1);
    const row = await getRow(701);
    expect(row.status).toBe('ignored');
    expect(row.terminal_at).not.toBeNull();
  });

  it('3. missing secret produces no database write', async () => {
    const before = await countRows();
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: VALID_UPDATE,
    });
    expect(response.status).toBe(401);
    expect(await countRows()).toBe(before);
  });

  it('4. wrong secret produces no database write', async () => {
    const before = await countRows();
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': 'wrong', 'Content-Type': 'application/json' },
      body: VALID_UPDATE,
    });
    expect(response.status).toBe(401);
    expect(await countRows()).toBe(before);
  });

  it('5. invalid JSON produces no database write', async () => {
    const before = await countRows();
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
      body: '{bad json',
    });
    expect(response.status).toBe(400);
    expect(await countRows()).toBe(before);
  });

  it('6. invalid update_id produces no database write', async () => {
    const before = await countRows();
    const body = JSON.stringify({ update_id: 0, message: { from: { id: 42 }, chat: { id: 42, type: 'private' }, text: '/start' } });
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
      body,
    });
    expect(response.status).toBe(400);
    expect(await countRows()).toBe(before);
  });

  it('7. sequential duplicate preserves one unchanged row', async () => {
    await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
      body: VALID_UPDATE,
    });
    const first = await getRow(700);
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
      body: VALID_UPDATE,
    });
    expect(response.status).toBe(200);
    expect(await countRows(700)).toBe(1);
    const second = await getRow(700);
    expect(second.id).toBe(first.id);
    expect(second.received_at).toEqual(first.received_at);
  });

  it('8. concurrent HTTP duplicates produce exactly one row', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        fetch(`${base}/api/v1/telegram/webhook`, {
          method: 'POST',
          headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
          body: VALID_UPDATE,
        }),
      ),
    );
    for (const r of results) {
      expect(r.status).toBe(200);
    }
    expect(await countRows(700)).toBe(1);
  });

  it('9. duplicate during processing preserves active lease, fencing token and attempt count', async () => {
    // Seed a processing row with update_id 700.
    await prisma.$executeRawUnsafe(
      `INSERT INTO "telegram_webhook_updates" ("id","update_id","update_type","schema_version","event_type","telegram_user_id","telegram_chat_id","payload","status","attempt_count","lease_owner","lease_expires_at","fencing_token","received_at","processing_started_at") VALUES ($1::uuid,$2::bigint,'message',1,'command.start',42::bigint,42::bigint,'{}'::jsonb,'processing',3,'worker-a',clock_timestamp() + interval '60 seconds',7,'2026-12-26T10:00:00Z'::timestamptz,'2026-12-26T10:00:00Z'::timestamptz)`,
      '30000000-0000-4000-8000-000000000001',
      700n,
    );
    const before = await getRow(700);
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
      body: VALID_UPDATE,
    });
    expect(response.status).toBe(200);
    const after = await getRow(700);
    expect(after.status).toBe('processing');
    expect(after.lease_owner).toBe(before.lease_owner);
    expect(after.fencing_token).toEqual(before.fencing_token);
    expect(after.attempt_count).toBe(before.attempt_count);
  });

  it('10. duplicate after processed/ignored/failed does not reset terminal state', async () => {
    // processed
    await prisma.$executeRawUnsafe(
      `INSERT INTO "telegram_webhook_updates" ("id","update_id","update_type","schema_version","event_type","telegram_user_id","telegram_chat_id","payload","status","attempt_count","fencing_token","received_at","terminal_at") VALUES ($1::uuid,$2::bigint,'message',1,'command.start',42::bigint,42::bigint,'{}'::jsonb,'processed',1,2,'2026-12-26T10:00:00Z'::timestamptz,'2026-12-26T10:00:00Z'::timestamptz)`,
      '30000000-0000-4000-8000-000000000002',
      700n,
    );
    const beforeProcessed = await getRow(700);
    await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
      body: VALID_UPDATE,
    });
    const afterProcessed = await getRow(700);
    expect(afterProcessed.status).toBe('processed');
    expect(afterProcessed.terminal_at).toEqual(beforeProcessed.terminal_at);

    // ignored
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "telegram_webhook_updates" CASCADE');
    await prisma.$executeRawUnsafe(
      `INSERT INTO "telegram_webhook_updates" ("id","update_id","update_type","schema_version","status","reason_code","payload","attempt_count","fencing_token","received_at","terminal_at") VALUES ($1::uuid,$2::bigint,'unknown',1,'ignored','unsupported_update_type','{}'::jsonb,0,0,'2026-12-26T10:00:00Z'::timestamptz,'2026-12-26T10:00:00Z'::timestamptz)`,
      '30000000-0000-4000-8000-000000000003',
      701n,
    );
    const ignoredBody = JSON.stringify({ update_id: 701, edited_message: { text: '/start' } });
    const beforeIgnored = await prisma.$queryRaw<Record<string, unknown>[]>`SELECT * FROM "telegram_webhook_updates" WHERE "update_id" = 701`;
    await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
      body: ignoredBody,
    });
    const afterIgnored = await prisma.$queryRaw<Record<string, unknown>[]>`SELECT * FROM "telegram_webhook_updates" WHERE "update_id" = 701`;
    expect((afterIgnored[0] as Record<string, unknown>).status).toBe('ignored');
    expect((afterIgnored[0] as Record<string, unknown>).terminal_at).toEqual((beforeIgnored[0] as Record<string, unknown>).terminal_at);

    // failed
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "telegram_webhook_updates" CASCADE');
    await prisma.$executeRawUnsafe(
      `INSERT INTO "telegram_webhook_updates" ("id","update_id","update_type","schema_version","event_type","telegram_user_id","telegram_chat_id","payload","status","attempt_count","fencing_token","received_at","terminal_at","last_error_code") VALUES ($1::uuid,$2::bigint,'message',1,'command.start',42::bigint,42::bigint,'{}'::jsonb,'failed',5,5,'2026-12-26T10:00:00Z'::timestamptz,'2026-12-26T10:00:00Z'::timestamptz,'attempts_exhausted')`,
      '30000000-0000-4000-8000-000000000004',
      700n,
    );
    const beforeFailed = await getRow(700);
    await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
      body: VALID_UPDATE,
    });
    const afterFailed = await getRow(700);
    expect(afterFailed.status).toBe('failed');
    expect(afterFailed.terminal_at).toEqual(beforeFailed.terminal_at);
    expect(afterFailed.attempt_count).toBe(beforeFailed.attempt_count);
  });

  it('11. persisted payload contains only approved normalized data', async () => {
    await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
      body: VALID_UPDATE,
    });
    const row = await getRow(700);
    expect(row.payload).toEqual({ kind: 'command', command: 'start' });
  });

  it('12. callback identifiers remain in dedicated column only', async () => {
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
      body: CALLBACK_UPDATE,
    });
    expect(response.status).toBe(200);
    const row = await getRow(702);
    expect(row.callback_query_id).toBe('cb-702');
    expect(row.payload).toEqual({ kind: 'language_callback', language: 'ru' });
    expect(Object.prototype.hasOwnProperty.call(row.payload, 'callback_query_id')).toBe(false);
  });

  it('13. rejected callback identifiers containing U+0000 do not reach PostgreSQL', async () => {
    const before = await countRows();
    const body = JSON.stringify({
      update_id: 703,
      callback_query: {
        id: 'cb\u0000bad',
        from: { id: 42 },
        message: { chat: { id: 42, type: 'private' } },
        data: 'lang:ru',
      },
    });
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
      body,
    });
    expect(response.status).toBe(400);
    expect(await countRows()).toBe(before);
  });

  it('14. no raw Telegram body or synthetic secret is persisted', async () => {
    await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
      body: VALID_UPDATE,
    });
    const row = await getRow(700);
    const serialized = JSON.stringify(row, (_key, value) =>
      typeof value === 'bigint' ? value.toString() : value,
    );
    expect(serialized).not.toContain(SECRET);
    expect(serialized).not.toContain('/start');
  });

  describe('Phase 1B.6 HTTP to mock transport', () => {
    const from = { id: 42, first_name: 'private-name' };
    const chat = { id: 42, type: 'private' };
    const command = (text: string) => ({ message: { from, chat, text } });
    const callback = (id: number, locale: string) => ({
      callback_query: { id: 'cb-' + id, from, message: { chat }, data: 'lang:' + locale },
    });

    async function submit(id: number, update: object, status = 200) {
      const response = await fetch(base + '/api/v1/telegram/webhook', {
        method: 'POST', redirect: 'error',
        headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
        body: JSON.stringify({ update_id: id, ...update }),
      });
      await response.arrayBuffer();
      expect(response.status).toBe(status);
    }

    function fixture() {
      const inbox = app.get(TelegramInboxRepository);
      const chats = app.get(TelegramChatRepository);
      const transport = new MockTelegramBotApiTransport();
      const worker = new TelegramWorkerService(inbox, chats, {
        transport, handler: createTelegramCommandHandler(chats),
      });
      return { inbox, chats, worker, transport };
    }

    it('commits one start under duplicate load and never replays its reply', async () => {
      const { worker, transport, chats } = fixture();
      const burst = () => Promise.all(Array.from({ length: 12 }, () => submit(710, command('/start'))));
      await burst();
      expect(await countRows()).toBe(1);
      expect((await worker.runOnce()).kind).toBe('processed');
      const terminal = await getRow(710);
      expect(terminal).toMatchObject({
        status: 'processed', attempt_count: 1, payload: { kind: 'command', command: 'start' },
        last_error_code: null, next_attempt_at: null, lease_owner: null,
      });
      const started = (await chats.findByTelegramChatId(42))?.botStartedAt;
      expect(started).toBeInstanceOf(Date);
      await burst();
      expect(await getRow(710)).toEqual(terminal);
      expect((await worker.runOnce()).kind).toBe('idle');
      await submit(711, command('/start'));
      expect((await worker.runOnce()).kind).toBe('processed');
      expect((await chats.findByTelegramChatId(42))?.botStartedAt).toEqual(started);
      expect(transport.calls).toMatchObject([
        { method: 'sendMessage', request: { chatId: 42, text: expect.stringContaining('выберите язык') } },
        { method: 'sendMessage', request: { chatId: 42, text: expect.stringContaining('Tilni tanlang.') } },
      ]);
    });

    it('orders replies, rejects stale history and respects the current locale', async () => {
      const { worker, transport, chats } = fixture();
      await submit(712, command('/help'));
      expect((await worker.runOnce()).kind).toBe('processed');
      await submit(713, callback(713, 'uz-Latn'));
      await prisma.$executeRaw`UPDATE telegram_webhook_updates SET
        next_attempt_at = clock_timestamp() + interval '1 hour' WHERE update_id = 713`;
      await submit(714, callback(714, 'ru'));
      expect((await worker.runOnce()).kind).toBe('processed');
      await prisma.$executeRaw`UPDATE telegram_webhook_updates SET next_attempt_at = NULL WHERE update_id = 713`;
      expect((await worker.runOnce()).kind).toBe('processed');
      await submit(715, command('/settings'));
      expect((await worker.runOnce()).kind).toBe('processed');
      expect((await chats.findByTelegramChatId(42))?.language).toBe('ru');
      expect(await getRow(714)).toMatchObject({
        callback_query_id: 'cb-714', payload: { kind: 'language_callback', language: 'ru' },
      });
      expect(transport.calls).toMatchObject([
        { method: 'sendMessage', request: { text: expect.stringContaining('Yordam') } },
        { method: 'answerCallbackQuery', request: { callbackQueryId: 'cb-714' } },
        { method: 'sendMessage', request: { text: '✅ Выбран русский язык.' } },
        { method: 'answerCallbackQuery', request: { callbackQueryId: 'cb-713', text: 'Запрос устарел.' } },
        { method: 'sendMessage', request: { text: expect.stringContaining('Текущий язык: Русский') } },
      ]);
    });

    it('does not dispatch rejected or ignored inputs or store private fields', async () => {
      const { worker, transport } = fixture();
      await submit(0, command('/start'), 400);
      await submit(716, command('/unknown private-message'));
      await submit(717, { message: { from, chat, contact: { phone_number: '+998000000000' } } }, 400);
      await submit(718, callback(718, 'de'));
      expect(await countRows()).toBe(2);
      for (const id of [716, 718]) {
        const row = await getRow(id);
        expect(row).toMatchObject({
          status: 'ignored', attempt_count: 0, callback_query_id: null, telegram_user_id: null,
          telegram_chat_id: null, last_error_code: null, next_attempt_at: null,
        });
        expect(row.payload).toEqual({});
      }
      expect((await worker.runOnce()).kind).toBe('idle');
      expect(transport.calls).toEqual([]);
    });

    it('keeps linking disabled and never retries an ambiguous reply', async () => {
      const { worker, transport, chats } = fixture();
      const synthetic = 'A'.repeat(43);
      await submit(719, command('/start link_' + synthetic));
      transport.enqueueResult({ outcome: 'ambiguous', reasonCode: 'timeout' });
      expect(await worker.runOnce()).toMatchObject({ kind: 'ignored', reason: 'linking_disabled' });
      const row = await getRow(719);
      expect(row).toMatchObject({ status: 'ignored', reason_code: 'linking_disabled', next_attempt_at: null });
      expect(row.payload).toEqual({
        kind: 'start_link', challenge_token_hash: createHash('sha256').update(synthetic).digest('hex'),
      });
      expect(await chats.findByTelegramChatId(42)).toBeNull();
      expect((await worker.runOnce()).kind).toBe('idle');
      expect(transport.calls).toEqual([{
        method: 'sendMessage', request: { chatId: 42, text: 'Hozircha hisobni bog‘lab bo‘lmaydi.' },
      }]);
    });

    it('honors an explicit silent plan over a legacy reply after a fenced commit', async () => {
      await submit(721, command('/help'));
      const { inbox, transport, chats } = fixture();
      let legacyCalls = 0;
      const worker = new TelegramWorkerService(inbox, chats, {
        transport,
        handler: async () => ({ replyPlan: { kind: 'none' } }),
        postCommitReply: async () => { legacyCalls++; },
      });
      expect((await worker.runOnce()).kind).toBe('processed');
      expect(await getRow(721)).toMatchObject({ status: 'processed', attempt_count: 1 });
      expect(legacyCalls).toBe(0);
      expect(transport.calls).toEqual([]);
    });

    it('persists only safe retry metadata after an injected serialization failure', async () => {
      await submit(722, command('/help'));
      const { inbox, transport, chats } = fixture();
      const worker = new TelegramWorkerService(inbox, chats, {
        transport, jitter: () => 0,
        handler: async () => { throw Object.assign(new Error('private-detail'), { code: '40001' }); },
      });
      expect(await worker.runOnce()).toEqual({ kind: 'retry_scheduled', delaySeconds: 2 });
      expect(await getRow(722)).toMatchObject({
        status: 'received', attempt_count: 1, last_error_code: 'telegram_processing_failed',
        next_attempt_at: expect.any(Date), lease_owner: null, terminal_at: null,
      });
      expect(transport.calls).toEqual([]);
    });

    it('keeps a committed preference when the acknowledgement times out', async () => {
      const { worker, transport, chats } = fixture();
      transport.enqueueResult({ outcome: 'ambiguous', reasonCode: 'timeout' });
      await submit(720, callback(720, 'uz-Latn'));
      expect((await worker.runOnce()).kind).toBe('processed');
      expect(await getRow(720)).toMatchObject({ status: 'processed', attempt_count: 1, next_attempt_at: null });
      expect((await chats.findByTelegramChatId(42))?.language).toBe('uz-Latn');
      expect((await worker.runOnce()).kind).toBe('idle');
      expect(transport.calls).toEqual([{ method: 'answerCallbackQuery', request: { callbackQueryId: 'cb-720' } }]);
    });
  });
});
