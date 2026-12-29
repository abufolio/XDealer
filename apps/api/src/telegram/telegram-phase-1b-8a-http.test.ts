import 'reflect-metadata';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createApplication } from '../app.factory.js';
import { loadConfig } from '../config/env.js';
import { createAppLogger } from '../logging/logger.js';
import { TelegramInboxRepository } from './telegram-inbox.repository.js';

const ENV_OWNER: Record<string, string> = {
  NODE_ENV: 'development',
  PORT: '4000',
  API_BASE_URL: 'http://localhost:4000',
  WEB_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
  TELEGRAM_ENABLED: 'true',
  TELEGRAM_BOT_TOKEN: '123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  TELEGRAM_WEBHOOK_SECRET: 'synthetic_webhook_secret_A1',
  TELEGRAM_OWNER_USER_ID: '42',
};

const ENV_DISABLED: Record<string, string> = {
  NODE_ENV: 'development',
  PORT: '4000',
  API_BASE_URL: 'http://localhost:4000',
  WEB_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
  TELEGRAM_ENABLED: 'false',
};

const SECRET = ENV_OWNER.TELEGRAM_WEBHOOK_SECRET;
const OWNER_UPDATE = JSON.stringify({
  update_id: 800,
  message: { from: { id: 42, is_bot: false }, chat: { id: 42, type: 'private' }, text: '/start' },
});
const NON_OWNER_UPDATE = JSON.stringify({
  update_id: 801,
  message: { from: { id: 7, is_bot: false }, chat: { id: 7, type: 'private' }, text: '/start' },
});
const IGNORED_UPDATE = JSON.stringify({ update_id: 802, edited_message: { text: '/start' } });
const CALLBACK_UPDATE = JSON.stringify({
  update_id: 803,
  callback_query: {
    id: 'cb-1',
    from: { id: 42, is_bot: false },
    data: 'lang:ru',
    message: { from: { id: 99, is_bot: true }, chat: { id: 42, type: 'private' }, message_id: 1 },
  },
});

describe('Phase 1B.8A HTTP H01-H08 owner and ingress', () => {
  let app: Awaited<ReturnType<typeof createApplication>>;
  let base = '';

  beforeAll(async () => {
    const config = loadConfig(ENV_OWNER);
    const logger = createAppLogger(config);
    app = await createApplication(config, logger, { testMode: true });
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    if (typeof address !== 'object' || address === null) throw new Error('expected bound address');
    base = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  it('H01 returns 200 for an owner update', async () => {
    const spy = vi.spyOn(TelegramInboxRepository.prototype, 'acceptUpdate').mockResolvedValue({
      accepted: true,
      row: { status: 'received' } as never,
    });
    try {
      const response = await fetch(`${base}/api/v1/telegram/webhook`, {
        method: 'POST',
        headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
        body: OWNER_UPDATE,
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('H02 returns 200 without durable acceptance for a non-owner', async () => {
    const spy = vi.spyOn(TelegramInboxRepository.prototype, 'acceptUpdate').mockResolvedValue({
      accepted: true,
      row: { status: 'received' } as never,
    });
    try {
      const response = await fetch(`${base}/api/v1/telegram/webhook`, {
        method: 'POST',
        headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
        body: NON_OWNER_UPDATE,
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('H03 returns 401 without a valid secret', async () => {
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: OWNER_UPDATE,
    });
    expect(response.status).toBe(401);
  });

  it('H04 returns 200 for an ignored update', async () => {
    const spy = vi.spyOn(TelegramInboxRepository.prototype, 'acceptIgnoredUpdate').mockResolvedValue({
      accepted: true,
      row: { status: 'ignored' } as never,
    });
    try {
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
      body: IGNORED_UPDATE,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    } finally {
      spy.mockRestore();
    }
  });

  it.each([
    { message: { from: { id: 42, is_bot: true }, chat: { id: 42, type: 'private' }, text: '/start' } },
    { message: { from: { id: 7, is_bot: false }, chat: { id: 7, type: 'private' }, text: '/unknown' } },
    { callback_query: { from: { id: 7, is_bot: false }, id: 'cb', data: 'lang:ru',
      message: { from: { id: 42, is_bot: false }, chat: { id: 42, type: 'private' } } } },
  ])('does not store unauthorized updates %#', async (update) => {
    const accepted = vi.spyOn(TelegramInboxRepository.prototype, 'acceptUpdate').mockRejectedValue(new Error());
    const ignored = vi.spyOn(TelegramInboxRepository.prototype, 'acceptIgnoredUpdate').mockRejectedValue(new Error());
    try {
      const response = await fetch(base + '/api/v1/telegram/webhook', {
        method: 'POST',
        headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
        body: JSON.stringify({ update_id: 901, ...update }),
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
      expect(accepted).not.toHaveBeenCalled();
      expect(ignored).not.toHaveBeenCalled();
    } finally {
      accepted.mockRestore();
      ignored.mockRestore();
    }
  });

  it('H05 returns 200 for an owner callback', async () => {
    const spy = vi.spyOn(TelegramInboxRepository.prototype, 'acceptUpdate').mockResolvedValue({
      accepted: true,
      row: { status: 'received' } as never,
    });
    const spyIgnored = vi.spyOn(TelegramInboxRepository.prototype, 'acceptIgnoredUpdate').mockResolvedValue({
      accepted: true,
      row: { status: 'ignored' } as never,
    });
    try {
      const response = await fetch(`${base}/api/v1/telegram/webhook`, {
        method: 'POST',
        headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
        body: CALLBACK_UPDATE,
      });
      expect(response.status).toBe(200);
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
      spyIgnored.mockRestore();
    }
  });

  it('H06 does not return 200 early while repository acceptance is pending', async () => {
    let resolveAccept: (value: unknown) => void = () => undefined;
    const acceptPromise = new Promise((resolve) => {
      resolveAccept = resolve;
    });
    const spy = vi
      .spyOn(TelegramInboxRepository.prototype, 'acceptUpdate')
      .mockReturnValue(acceptPromise as never);
    try {
      const responsePromise = fetch(`${base}/api/v1/telegram/webhook`, {
        method: 'POST',
        headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
        body: OWNER_UPDATE,
      });
      const early = await Promise.race([
        responsePromise.then(() => 'resolved'),
        new Promise<string>((resolve) => setTimeout(() => resolve('pending'), 50)),
      ]);
      expect(early).toBe('pending');
      resolveAccept({ accepted: true, row: { status: 'received' } });
      const response = await responsePromise;
      expect(response.status).toBe(200);
    } finally {
      spy.mockRestore();
    }
  });

  it('H07 does not return 200 when repository acceptance rejects', async () => {
    const spy = vi
      .spyOn(TelegramInboxRepository.prototype, 'acceptUpdate')
      .mockRejectedValue(new Error('database unavailable'));
    try {
      const response = await fetch(`${base}/api/v1/telegram/webhook`, {
        method: 'POST',
        headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET, 'Content-Type': 'application/json' },
        body: OWNER_UPDATE,
      });
      expect(response.status).not.toBe(200);
    } finally {
      spy.mockRestore();
    }
  });

  it('H08 rejects unsupported HTTP methods', async () => {
    const response = await fetch(`${base}/api/v1/telegram/webhook`, { method: 'GET' });
    expect(response.status).not.toBe(200);
  });
});

describe('Phase 1B.8A HTTP H09-H14 disabled and edge cases', () => {
  let app: Awaited<ReturnType<typeof createApplication>>;
  let base = '';

  beforeAll(async () => {
    const config = loadConfig(ENV_DISABLED);
    const logger = createAppLogger(config);
    app = await createApplication(config, logger, { testMode: true });
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    if (typeof address !== 'object' || address === null) throw new Error('expected bound address');
    base = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  it('H09 does not register the webhook route when disabled', async () => {
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: OWNER_UPDATE,
    });
    expect(response.status).toBe(404);
  });

  it('H10 keeps protected routes protected', async () => {
    const response = await fetch(`${base}/api/v1/companies`, { method: 'GET' });
    expect(response.status).toBe(401);
  });

  it('H11 handles a health request', async () => {
    const response = await fetch(`${base}/api/v1/health`);
    expect(response.status).toBe(200);
  });

  it('H12 handles an unknown path', async () => {
    const response = await fetch(`${base}/api/v1/does-not-exist`);
    expect(response.status).toBe(404);
  });

  it('H13 supports CORS preflight on health', async () => {
    const response = await fetch(`${base}/api/v1/health`, { method: 'OPTIONS' });
    expect([200, 204]).toContain(response.status);
  });

  it('H14 rejects malformed JSON', async () => {
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json',
    });
    expect(response.status).not.toBe(200);
  });
});
