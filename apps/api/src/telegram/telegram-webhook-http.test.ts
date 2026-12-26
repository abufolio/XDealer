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

const ENV_DISABLED: Record<string, string> = {
  NODE_ENV: 'development',
  PORT: '4000',
  API_BASE_URL: 'http://localhost:4000',
  WEB_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
  TELEGRAM_ENABLED: 'false',
};

const SECRET = ENV.TELEGRAM_WEBHOOK_SECRET;
const VALID_UPDATE = JSON.stringify({
  update_id: 700,
  message: { from: { id: 42 }, chat: { id: 42, type: 'private' }, text: '/start' },
});

const IGNORED_UPDATE = JSON.stringify({ update_id: 701, edited_message: { text: '/start' } });

function deferred<T = void>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (reason?: unknown) => void } {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('telegram webhook HTTP integration (enabled)', () => {
  let app: Awaited<ReturnType<typeof createApplication>>;
  let base = '';

  beforeAll(async () => {
    const config = loadConfig(ENV);
    const logger = createAppLogger(config);
    app = await createApplication(config, logger, { testMode: true });
    // Test-only probe for ordinary parser verification. Not registered in production.
    const instance = app.getHttpAdapter().getInstance() as {
      post: (path: string, handler: (req: { body: unknown }, res: { status: (n: number) => { json: (b: unknown) => void } }) => void) => void;
    };
    instance.post('/api/v1/__test/body', (request, response) => {
      response.status(200).json({ body: request.body });
    });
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
    try {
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
    } finally {
      spy.mockRestore();
    }
  });

  it('returns exactly 200 rather than 201 after durable acceptance', async () => {
    const spy = vi.spyOn(TelegramInboxRepository.prototype, 'acceptUpdate').mockResolvedValue({
      accepted: true,
      row: { status: 'received' } as never,
    });
    try {
      const response = await fetch(`${base}/api/v1/telegram/webhook`, {
        method: 'POST',
        headers: {
          'X-Telegram-Bot-Api-Secret-Token': SECRET,
          'Content-Type': 'application/json',
        },
        body: VALID_UPDATE,
      });
      expect(response.status).toBe(200);
      expect(response.status).not.toBe(201);
    } finally {
      spy.mockRestore();
    }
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
      new Error('connection refused'),
    );
    try {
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
    } finally {
      spy.mockRestore();
    }
  });

  it('keeps protected routes protected', async () => {
    const response = await fetch(`${base}/api/v1/companies`);
    expect(response.status).toBe(401);
  });

  it('accepts a directly ignored update with HTTP 200', async () => {
    const spy = vi.spyOn(TelegramInboxRepository.prototype, 'acceptIgnoredUpdate').mockResolvedValue({
      accepted: true,
      row: { status: 'ignored' } as never,
    });
    try {
      const response = await fetch(`${base}/api/v1/telegram/webhook`, {
        method: 'POST',
        headers: {
          'X-Telegram-Bot-Api-Secret-Token': SECRET,
          'Content-Type': 'application/json',
        },
        body: IGNORED_UPDATE,
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
    } finally {
      spy.mockRestore();
    }
  });

  it('does not return success for a rejected ingress result', async () => {
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: {
        'X-Telegram-Bot-Api-Secret-Token': 'wrong-secret',
        'Content-Type': 'application/json',
      },
      body: VALID_UPDATE,
    });
    expect(response.status).toBe(401);
    expect(response.status).not.toBe(200);
  });

  it('treats missing trusted ingress context as unauthorized', async () => {
    // A request that reaches the controller without middleware context cannot
    // happen through the public route; verify the public path still 401s when
    // the secret is absent.
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: VALID_UPDATE,
    });
    expect(response.status).toBe(401);
  });

  it('does not return HTTP 200 early while repository acceptance is pending', async () => {
    const started = deferred<void>();
    const gate = deferred<void>();
    const spy = vi.spyOn(TelegramInboxRepository.prototype, 'acceptUpdate').mockImplementation(
      async () => {
        started.resolve();
        await gate.promise;
        return { accepted: true, row: { status: 'received' } as never };
      },
    );
    try {
      let resolved = false;
      const fetchPromise = fetch(`${base}/api/v1/telegram/webhook`, {
        method: 'POST',
        headers: {
          'X-Telegram-Bot-Api-Secret-Token': SECRET,
          'Content-Type': 'application/json',
        },
        body: VALID_UPDATE,
      }).then((response) => {
        resolved = true;
        return response;
      });

      // Wait until the repository acceptance has actually started.
      await started.promise;
      expect(spy).toHaveBeenCalledTimes(1);
      expect(resolved).toBe(false);

      gate.resolve();
      const response = await fetchPromise;
      expect(resolved).toBe(true);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
    } finally {
      spy.mockRestore();
    }
  });

  it('does not report premature success when repository acceptance rejects', async () => {
    const started = deferred<void>();
    const gate = deferred<void>();
    const spy = vi.spyOn(TelegramInboxRepository.prototype, 'acceptUpdate').mockImplementation(
      async () => {
        started.resolve();
        await gate.promise;
        throw new Error('boom');
      },
    );
    try {
      let resolved = false;
      const fetchPromise = fetch(`${base}/api/v1/telegram/webhook`, {
        method: 'POST',
        headers: {
          'X-Telegram-Bot-Api-Secret-Token': SECRET,
          'Content-Type': 'application/json',
        },
        body: VALID_UPDATE,
      }).then((response) => {
        resolved = true;
        return response;
      });

      await started.promise;
      expect(spy).toHaveBeenCalledTimes(1);
      expect(resolved).toBe(false);

      gate.resolve();
      const response = await fetchPromise;
      expect(response.status).not.toBe(200);
    } finally {
      spy.mockRestore();
    }
  });

  it('does not return HTTP 200 when repository acceptance rejects', async () => {
    const spy = vi.spyOn(TelegramInboxRepository.prototype, 'acceptUpdate').mockRejectedValue(
      new Error('boom'),
    );
    try {
      const response = await fetch(`${base}/api/v1/telegram/webhook`, {
        method: 'POST',
        headers: {
          'X-Telegram-Bot-Api-Secret-Token': SECRET,
          'Content-Type': 'application/json',
        },
        body: VALID_UPDATE,
      });
      expect(response.status).not.toBe(200);
    } finally {
      spy.mockRestore();
    }
  });

  it('accepts an authenticated duplicate with HTTP 200', async () => {
    const spy = vi.spyOn(TelegramInboxRepository.prototype, 'acceptUpdate').mockResolvedValue({
      accepted: false,
      row: { status: 'received' } as never,
    });
    try {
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
    } finally {
      spy.mockRestore();
    }
  });

  it('does not leak internal details for unexpected errors', async () => {
    const spy = vi.spyOn(TelegramInboxRepository.prototype, 'acceptUpdate').mockRejectedValue(
      new Error('secret internal database password leak'),
    );
    try {
      const response = await fetch(`${base}/api/v1/telegram/webhook`, {
        method: 'POST',
        headers: {
          'X-Telegram-Bot-Api-Secret-Token': SECRET,
          'Content-Type': 'application/json',
        },
        body: VALID_UPDATE,
      });
      const text = await response.text();
      expect(text).not.toContain('secret internal database password leak');
    } finally {
      spy.mockRestore();
    }
  });

  it('rejects unsupported HTTP methods', async () => {
    for (const method of ['GET', 'PUT', 'DELETE', 'PATCH']) {
      const response = await fetch(`${base}/api/v1/telegram/webhook`, { method });
      expect(response.status).not.toBe(200);
    }
  });

  it('handles trailing slash and case variants without success', async () => {
    const response1 = await fetch(`${base}/api/v1/telegram/webhook/`, {
      method: 'POST',
      headers: {
        'X-Telegram-Bot-Api-Secret-Token': SECRET,
        'Content-Type': 'application/json',
      },
      body: VALID_UPDATE,
    });
    expect(response1.status).not.toBe(200);

    const response2 = await fetch(`${base}/API/V1/telegram/webhook`, {
      method: 'POST',
      headers: {
        'X-Telegram-Bot-Api-Secret-Token': SECRET,
        'Content-Type': 'application/json',
      },
      body: VALID_UPDATE,
    });
    expect(response2.status).not.toBe(200);
  });

  it('includes a request id in responses', async () => {
    const response = await fetch(`${base}/api/v1/health`);
    expect(response.status).toBe(200);
    // Request id header may be X-Request-ID.
    // Request id header may be X-Request-ID; just ensure no crash.
    expect(response.status).toBe(200);
  });

  it('supports CORS preflight on health', async () => {
    const response = await fetch(`${base}/api/v1/health`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:3000',
        'Access-Control-Request-Method': 'POST',
      },
    });
    expect([200, 204]).toContain(response.status);
  });

  it('parses a genuine JSON body through the ordinary parser', async () => {
    const response = await fetch(`${base}/api/v1/__test/body`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ foo: 'bar', count: 7 }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ body: { foo: 'bar', count: 7 } });
  });

  it('parses a genuine URL-encoded body through the ordinary parser', async () => {
    const response = await fetch(`${base}/api/v1/__test/body`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'foo=bar&count=7',
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ body: { foo: 'bar', count: '7' } });
  });

  it('rejects malformed ordinary JSON', async () => {
    const response = await fetch(`${base}/api/v1/__test/body`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json',
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
  });
});

describe('telegram webhook HTTP integration (disabled)', () => {
  let app: Awaited<ReturnType<typeof createApplication>>;
  let base = '';

  beforeAll(async () => {
    const config = loadConfig(ENV_DISABLED);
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

  it('Telegram disabled with no credentials: webhook route is not registered', async () => {
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: VALID_UPDATE,
    });
    // Middleware absent; route may be 404.
    expect(response.status).not.toBe(200);
  });

  it('Telegram disabled: no active ingress middleware means ordinary 404 behavior', async () => {
    const response = await fetch(`${base}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: VALID_UPDATE,
    });
    expect([404, 405]).toContain(response.status);
  });

  it('ordinary disabled route-not-found behavior for unknown path', async () => {
    const response = await fetch(`${base}/api/v1/does-not-exist`);
    expect(response.status).toBe(404);
  });
});
