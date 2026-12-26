import 'reflect-metadata';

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
});
