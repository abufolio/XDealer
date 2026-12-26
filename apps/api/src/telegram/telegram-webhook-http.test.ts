import 'reflect-metadata';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createApplication } from '../app.factory.js';
import { loadConfig } from '../config/env.js';
import { createAppLogger } from '../logging/logger.js';
import { TelegramInboxRepository } from './telegram-inbox.repository.js';

const ENV: Record<string, string> = {
  NODE_ENV: 'development',
  PORT: '4000',
  API_BASE_URL: 'http://localhost:4000',
  WEB_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
  TELEGRAM_ENABLED: 'true',
  TELEGRAM_BOT_TOKEN: '123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  TELEGRAM_WEBHOOK_SECRET: 'synthetic_webhook_secret_A1',
};

const SECRET = ENV.TELEGRAM_WEBHOOK_SECRET;
const VALID_UPDATE = JSON.stringify({
  update_id: 700,
  message: { from: { id: 42 }, chat: { id: 42, type: 'private' }, text: '/start' },
});

describe('telegram webhook HTTP integration', () => {
  let app: Awaited<ReturnType<typeof createApplication>>;
  let base = '';

  beforeAll(async () => {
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
  });

  it('returns 200 after durable acceptance', async () => {
    const spy = vi.spyOn(TelegramInboxRepository.prototype, 'acceptUpdate').mockResolvedValue({
      accepted: true,
      row: { status: 'received' } as never,
    });
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: {
        'X-Telegram-Bot-Api-Secret-Token': SECRET,
        'Content-Type': 'application/json',
      },
      body: VALID_UPDATE,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    spy.mockRestore();
  });

  it('returns 401 without a valid Telegram secret', async () => {
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: VALID_UPDATE,
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { code: 'TELEGRAM_WEBHOOK_UNAUTHORIZED' },
    });
  });

  it('maps database failure to 503', async () => {
    const spy = vi.spyOn(TelegramInboxRepository.prototype, 'acceptUpdate').mockRejectedValue(
      new Error('database unavailable'),
    );
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: {
        'X-Telegram-Bot-Api-Secret-Token': SECRET,
        'Content-Type': 'application/json',
      },
      body: VALID_UPDATE,
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      error: { code: 'TELEGRAM_ACCEPTANCE_UNAVAILABLE' },
    });
    spy.mockRestore();
  });

  it('keeps protected routes protected', async () => {
    const response = await fetch(`${base}/api/v1/companies`);
    expect(response.status).toBe(401);
  });
});
