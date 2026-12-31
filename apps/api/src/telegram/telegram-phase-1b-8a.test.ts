import { describe, expect, it, vi } from 'vitest';

import { validateConfig } from '../config/env.js';
import { FetchTelegramBotApiTransport } from './telegram-fetch.transport.js';
import {
  TelegramOwnerPolicy,
  parseTelegramOwnerUserId,
  authorizeTelegramOwnerUpdate,
  createTelegramOwnerPolicy,
} from './telegram-owner-policy.js';
import { TelegramWorkerService } from './telegram-worker.service.js';
import type { TelegramInboxRepository } from './telegram-inbox.repository.js';
import type { TelegramChatRepository } from './telegram-chat.repository.js';
import type { TelegramInboxRow } from './telegram-inbox.repository.js';

function makeResponse(body: unknown, status = 200, redirected = false): Response {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  const response = new Response(text, { status });
  Object.defineProperty(response, 'redirected', { value: redirected });
  return response;
}

describe('Phase 1B.8A U01-U05 transport core', () => {
  it('U01 uses the fixed HTTPS Telegram origin', async () => {
    const fetchImpl = vi.fn(async () =>
      makeResponse({ ok: true, result: { message_id: 1 } }),
    );
    const transport = new FetchTelegramBotApiTransport({
      botToken: '123:secret',
      fetch: fetchImpl as unknown as (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
    });
    await transport.sendMessage({ chatId: 1, text: 'hi' });
    expect(fetchImpl).toHaveBeenCalledOnce();
    const firstCall = (fetchImpl.mock.calls as unknown as Array<[unknown, { body?: string } | undefined]>)[0];
    expect(String(firstCall?.[0])).toBe(
      'https://api.telegram.org/bot123:secret/sendMessage',
    );
  });

  it('U02 rejects redirects', async () => {
    const fetchImpl = vi.fn(async () => makeResponse({}, 302, true));
    const transport = new FetchTelegramBotApiTransport({
      botToken: '123:secret',
      fetch: fetchImpl as unknown as (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
    });
    const result = await transport.sendMessage({ chatId: 1, text: 'hi' });
    expect(result).toEqual({ outcome: 'permanent_failure', code: 'invalid_request' });
  });

  it('U03 reports timeout as ambiguous', async () => {
    const fetchImpl = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), {
            once: true,
          });
        }),
    );
    const transport = new FetchTelegramBotApiTransport({
      botToken: '123:secret',
      fetch: fetchImpl as unknown as (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
      timeoutMs: 10,
    });
    const result = await transport.sendMessage({ chatId: 1, text: 'hi' });
    expect(result).toEqual({ outcome: 'ambiguous', reasonCode: 'timeout' });
  });

  it('U04 enforces the 64 KiB response limit', async () => {
    const huge = new Uint8Array(70_000);
    const fetchImpl = vi.fn(async () => new Response(huge));
    const transport = new FetchTelegramBotApiTransport({
      botToken: '123:secret',
      fetch: fetchImpl as unknown as (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
      maxResponseBytes: 65_536,
    });
    const result = await transport.sendMessage({ chatId: 1, text: 'hi' });
    expect(result).toEqual({ outcome: 'ambiguous', reasonCode: 'unknown_response' });
  });

  it('U05 classifies HTTP 403 as rejected', async () => {
    const fetchImpl = vi.fn(async () =>
      makeResponse({ ok: false, error_code: 403, description: 'forbidden' }),
    );
    const transport = new FetchTelegramBotApiTransport({
      botToken: '123:secret',
      fetch: fetchImpl as unknown as (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
    });
    const result = await transport.sendMessage({ chatId: 1, text: 'hi' });
    expect(result).toEqual({ outcome: 'rejected', code: 'forbidden' });
  });
});

describe('Phase 1B.8A U06-U10 transport responses', () => {
  it('U06 validates retry_after as a positive safe integer', async () => {
    const fetchImpl = vi.fn(async () =>
      makeResponse({
        ok: false,
        error_code: 429,
        parameters: { retry_after: 3 },
      }),
    );
    const transport = new FetchTelegramBotApiTransport({
      botToken: '123:secret',
      fetch: fetchImpl as unknown as (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
    });
    const result = await transport.sendMessage({ chatId: 1, text: 'hi' });
    expect(result).toEqual({ outcome: 'rate_limited', retryAfterSeconds: 3 });
  });

  it('U07 rejects invalid retry_after', async () => {
    const fetchImpl = vi.fn(async () =>
      makeResponse({
        ok: false,
        error_code: 429,
        parameters: { retry_after: 0 },
      }),
    );
    const transport = new FetchTelegramBotApiTransport({
      botToken: '123:secret',
      fetch: fetchImpl as unknown as (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
    });
    const result = await transport.sendMessage({ chatId: 1, text: 'hi' });
    expect(result).toEqual({ outcome: 'permanent_failure', code: 'invalid_request' });
  });

  it('U08 makes exactly one outbound request', async () => {
    const fetchImpl = vi.fn(async () => makeResponse({}, 500));
    const transport = new FetchTelegramBotApiTransport({
      botToken: '123:secret',
      fetch: fetchImpl as unknown as (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
    });
    await transport.sendMessage({ chatId: 1, text: 'hi' });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('U09 requires a message id for sendMessage success', async () => {
    const fetchImpl = vi.fn(async () =>
      makeResponse({ ok: true, result: { chat: { id: 1 } } }),
    );
    const transport = new FetchTelegramBotApiTransport({
      botToken: '123:secret',
      fetch: fetchImpl as unknown as (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
    });
    const result = await transport.sendMessage({ chatId: 1, text: 'hi' });
    expect(result).toEqual({ outcome: 'ambiguous', reasonCode: 'unknown_response' });
  });

  it('U10 answerCallbackQuery does not send a chat id field', async () => {
    const fetchImpl = vi.fn(async () =>
      makeResponse({ ok: true, result: true }),
    );
    const transport = new FetchTelegramBotApiTransport({
      botToken: '123:secret',
      fetch: fetchImpl as unknown as (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
    });
    const result = await transport.answerCallbackQuery({ callbackQueryId: 'cb-1' });
    expect(result).toEqual({ outcome: 'callback_answered' });
    const callbackCall = (fetchImpl.mock.calls as unknown as Array<[unknown, { body?: string } | undefined]>)[0];
    const body = JSON.parse(String(callbackCall?.[1]?.body));
    expect(body).not.toHaveProperty('chat_id');
  });
});

describe('Phase 1B.8A U11-U15 shutdown and destination', () => {
  it('U11 cancels in-flight requests on shutdown', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      return await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), {
          once: true,
        });
      });
    });
    const transport = new FetchTelegramBotApiTransport({
      botToken: '123:secret',
      fetch: fetchImpl as unknown as (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
      timeoutMs: 1000,
    });
    const promise = transport.sendMessage({ chatId: 1, text: 'hi' });
    transport.shutdown();
    const result = await promise;
    expect(result.outcome).toBe('ambiguous');
  });

  it('U12 enforces transport destination authorization', async () => {
    const fetchImpl = vi.fn(async () =>
      makeResponse({ ok: true, result: { message_id: 1 } }),
    );
    const transport = new FetchTelegramBotApiTransport({
      botToken: '123:secret',
      fetch: fetchImpl as unknown as (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
      ownerUserId: 42,
    });
    const denied = await transport.sendMessage({ chatId: 7, text: 'hi' });
    const allowed = await transport.sendMessage({ chatId: 42, text: 'hi' });
    expect(denied).toEqual({ outcome: 'rejected', code: 'forbidden' });
    expect(allowed).toEqual({ outcome: 'message_sent', messageId: 1 });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('U13 does not leak the bot token in a thrown constructor error', () => {
    expect(
      () => new FetchTelegramBotApiTransport({ fetch: vi.fn() as unknown as (input: string | URL | Request, init?: RequestInit) => Promise<Response> }),
    ).toThrow(/bot token is required/i);
  });

  it('U14 tracks active requests', async () => {
    let resolveFetch: (value: Response) => void = () => undefined;
    const fetchImpl = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const transport = new FetchTelegramBotApiTransport({
      botToken: '123:secret',
      fetch: fetchImpl as unknown as (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
      timeoutMs: 1000,
    });
    const promise = transport.sendMessage({ chatId: 1, text: 'hi' });
    expect(transport.activeRequestCount).toBe(1);
    resolveFetch(makeResponse({ ok: true, result: { message_id: 1 } }));
    await promise;
    expect(transport.activeRequestCount).toBe(0);
  });

  it('U15 treats an external shutdown signal as cancellation', async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      return await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), {
          once: true,
        });
      });
    });
    const transport = new FetchTelegramBotApiTransport({
      botToken: '123:secret',
      fetch: fetchImpl as unknown as (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
      signal: controller.signal,
      timeoutMs: 1000,
    });
    const promise = transport.sendMessage({ chatId: 1, text: 'hi' });
    controller.abort();
    const result = await promise;
    expect(result.outcome).toBe('ambiguous');
  });
});

describe('Phase 1B.8A U16-U25 owner policy', () => {
  it('U16 defaults to deny when owner is not configured', () => {
    const policy = createTelegramOwnerPolicy(undefined);
    const result = policy.authorizeMessage({
      from: { id: 42 },
      chat: { id: 42, type: 'private' },
    });
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toBe('owner_not_configured');
  });

  it('U17 accepts a numeric 52-bit owner id', () => {
    const parsed = parseTelegramOwnerUserId(2 ** 52 - 1);
    expect(parsed.ok).toBe(true);
  });

  it('U18 rejects malformed numeric identifiers', () => {
    for (const value of [0, -1, 1.5, 2 ** 52, 'abc', '01', true, null]) {
      expect(parseTelegramOwnerUserId(value).ok).toBe(false);
    }
  });

  it('U19 requires private chat', () => {
    const result = authorizeTelegramOwnerUpdate(
      {
        message: {
          from: { id: 42, is_bot: false },
          chat: { id: 42, type: 'group' },
        },
      },
      42,
    );
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toBe('non_private_chat');
  });

  it('U20 rejects bot senders', () => {
    const result = authorizeTelegramOwnerUpdate(
      {
        message: {
          from: { id: 42, is_bot: true },
          chat: { id: 42, type: 'private' },
        },
      },
      42,
    );
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toBe('bot_sender');
  });

  it('U21 requires sender and chat identity to match', () => {
    const result = authorizeTelegramOwnerUpdate(
      {
        message: {
          from: { id: 42, is_bot: false },
          chat: { id: 7, type: 'private' },
        },
      },
      42,
    );
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toBe('identity_mismatch');
  });

  it('U22 rejects inline-only callback context', () => {
    const result = authorizeTelegramOwnerUpdate(
      {
        callback_query: {
          id: 'cb-1',
          from: { id: 42, is_bot: false },
        },
      },
      42,
    );
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toBe('inline_callback');
  });

  it('U23 rejects missing callback context', () => {
    const result = authorizeTelegramOwnerUpdate({ callback_query: { from: { id: 42 } } }, 42);
    expect(result.allowed).toBe(false);
  });

  it('U24 accepts a trusted private callback', () => {
    const result = authorizeTelegramOwnerUpdate(
      {
        callback_query: {
          from: { id: 42, is_bot: false },
          message: { chat: { id: 42, type: 'private' } },
        },
      },
      42,
    );
    expect(result.allowed).toBe(true);
  });

  it('U25 rejects a non-owner', () => {
    const result = authorizeTelegramOwnerUpdate(
      {
        message: {
          from: { id: 7, is_bot: false },
          chat: { id: 7, type: 'private' },
        },
      },
      42,
    );
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toBe('not_owner');
  });
});

describe('Phase 1B.8A U26-U30 configuration', () => {
  const botToken = `123456789:${'A'.repeat(35)}`;
  const baseEnv = {
    NODE_ENV: 'development',
    PORT: '4000',
    API_BASE_URL: 'http://localhost:4000',
    WEB_BASE_URL: 'http://localhost:3000',
    CORS_ORIGINS: 'http://localhost:3000',
    DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
    TELEGRAM_ENABLED: 'true',
    TELEGRAM_POLLER_ENABLED: 'true',
    TELEGRAM_BOT_TOKEN: botToken,
    TELEGRAM_WEBHOOK_SECRET: 'abcdefghijklmnopqrstuvwxyz012345',
    TELEGRAM_OWNER_USER_ID: '42',
  };

  it('U26 disables live transport by default', () => {
    const config = validateConfig({
      NODE_ENV: 'development',
      PORT: '4000',
      API_BASE_URL: 'http://localhost:4000',
      WEB_BASE_URL: 'http://localhost:3000',
      CORS_ORIGINS: 'http://localhost:3000',
      DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
    });
    expect(config.telegram.liveTransportEnabled).toBe(false);
    expect(config.telegram.ownerUserId).toBeUndefined();
  });

  it('U27 fails closed in test environments', () => {
    expect(() =>
      validateConfig({
        ...baseEnv,
        NODE_ENV: 'test',
        TELEGRAM_LIVE_TRANSPORT_ENABLED: 'true',
      }),
    ).toThrow();
  });

  it('U28 requires poller enabled for live transport', () => {
    expect(() =>
      validateConfig({
        ...baseEnv,
        TELEGRAM_POLLER_ENABLED: 'false',
        TELEGRAM_LIVE_TRANSPORT_ENABLED: 'true',
      }),
    ).toThrow();
  });

  it('U29 requires webhook secret for live transport', () => {
    expect(() =>
      validateConfig({
        ...baseEnv,
        TELEGRAM_WEBHOOK_SECRET: undefined,
        TELEGRAM_LIVE_TRANSPORT_ENABLED: 'true',
      }),
    ).toThrow();
  });

  it('U30 requires owner id for live transport', () => {
    expect(() =>
      validateConfig({
        ...baseEnv,
        TELEGRAM_OWNER_USER_ID: undefined,
        TELEGRAM_LIVE_TRANSPORT_ENABLED: 'true',
      }),
    ).toThrow();
  });

  it('U31 keeps owner authorization configured without live transport', () => {
    const config = validateConfig({
      ...baseEnv,
      TELEGRAM_LIVE_TRANSPORT_ENABLED: 'false',
    });
    expect(config.telegram.liveTransportEnabled).toBe(false);
    expect(config.telegram.ownerUserId).toBe(42);
  });
});

describe('Phase 1B.8A U32-U35 worker and adversarial', () => {
  function baseRow(overrides: Partial<TelegramInboxRow> = {}): TelegramInboxRow {
    return {
      id: '11111111-2222-4333-8444-555555555555',
      updateId: 1n,
      updateType: 'message',
      schemaVersion: 1,
      eventType: 'command.start',
      reasonCode: null,
      telegramUserId: 42n,
      telegramChatId: 42n,
      callbackQueryId: null,
      payload: { kind: 'command', command: 'start' },
      status: 'processing',
      attemptCount: 1,
      nextAttemptAt: null,
      leaseOwner: 'worker-1',
      leaseExpiresAt: new Date(Date.now() + 30000),
      fencingToken: 7n,
      receivedAt: new Date(),
      processingStartedAt: new Date(),
      terminalAt: null,
      lastErrorCode: null,
      ...overrides,
    };
  }

  it('U32 fails an unauthorized queued event without mutation or reply', async () => {
    const row = baseRow({ telegramUserId: 7n, telegramChatId: 7n });
    const inbox = {
      claimNext: vi.fn().mockResolvedValue(row),
      reclaimExpired: vi.fn().mockResolvedValue(null),
      findById: vi.fn().mockResolvedValue(row),
      completeWithDomain: vi.fn(),
      fail: vi.fn().mockResolvedValue(true),
      ignore: vi.fn().mockResolvedValue(true),
      scheduleRetry: vi.fn().mockResolvedValue(true),
      renewLease: vi.fn().mockResolvedValue(true),
    } as unknown as TelegramInboxRepository;
    const chat = {} as TelegramChatRepository;
    const sendMessage = vi.fn();
    const worker = new TelegramWorkerService(inbox, chat, {
      workerId: 'worker-1',
      jitter: () => 0,
      handler: async () => undefined,
      ownerUserId: 42,
      transport: { sendMessage, answerCallbackQuery: vi.fn() },
    });
    const result = await worker.runOnce();
    expect(result.kind).toBe('failed');
    expect(inbox.completeWithDomain).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
    expect(inbox.fail).toHaveBeenCalledWith(
      expect.objectContaining({ errorCode: 'telegram_owner_unauthorized' }),
    );
  });

  it('U33 prevents a linking-disabled reply for an unauthorized event', async () => {
    const row = baseRow({
      eventType: 'command.start.link',
      payload: { kind: 'start_link', challenge_token_hash: 'a'.repeat(64) },
      telegramUserId: 7n,
      telegramChatId: 7n,
    });
    const inbox = {
      claimNext: vi.fn().mockResolvedValue(row),
      reclaimExpired: vi.fn().mockResolvedValue(null),
      findById: vi.fn().mockResolvedValue(row),
      completeWithDomain: vi.fn(),
      fail: vi.fn().mockResolvedValue(true),
      ignore: vi.fn().mockResolvedValue(true),
      scheduleRetry: vi.fn().mockResolvedValue(true),
      renewLease: vi.fn().mockResolvedValue(true),
    } as unknown as TelegramInboxRepository;
    const chat = {
      findByTelegramChatId: vi.fn().mockResolvedValue({ telegramUserId: 7n, language: 'ru' }),
    } as unknown as TelegramChatRepository;
    const sendMessage = vi.fn();
    const worker = new TelegramWorkerService(inbox, chat, {
      workerId: 'worker-1',
      handler: vi.fn(),
      ownerUserId: 42,
      transport: { sendMessage, answerCallbackQuery: vi.fn() },
    });
    const result = await worker.runOnce();
    expect(result.kind).toBe('failed');
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('U34 preserves behavior when owner mode is not configured', async () => {
    const row = baseRow();
    const inbox = {
      claimNext: vi.fn().mockResolvedValue(row),
      reclaimExpired: vi.fn().mockResolvedValue(null),
      findById: vi.fn().mockResolvedValue(row),
      completeWithDomain: vi.fn().mockResolvedValue(undefined),
      fail: vi.fn().mockResolvedValue(true),
      ignore: vi.fn().mockResolvedValue(true),
      scheduleRetry: vi.fn().mockResolvedValue(true),
      renewLease: vi.fn().mockResolvedValue(true),
    } as unknown as TelegramInboxRepository;
    const chat = {} as TelegramChatRepository;
    const worker = new TelegramWorkerService(inbox, chat, {
      workerId: 'worker-1',
      jitter: () => 0,
      handler: async () => undefined,
    });
    const result = await worker.runOnce();
    expect(result.kind).toBe('processed');
  });

  it('U35 rejects an oversized owner id', () => {
    const policy = new TelegramOwnerPolicy(2 ** 52);
    expect(policy.isConfigured).toBe(false);
  });
});

describe('offline owner boundary', () => {
  it('never takes owner configuration from a webhook', () => {
    const message = { from: { id: 42, is_bot: false }, chat: { id: 42, type: 'private' } };
    expect(authorizeTelegramOwnerUpdate({ ownerId: 42, message }).allowed).toBe(false);
    expect(new TelegramOwnerPolicy().authorizeMessage({ ownerUserId: 42, message }).allowed).toBe(false);
  });

  it('uses the callback actor even when the keyboard was authored by a bot', () => {
    const message = { from: { id: 99, is_bot: true }, chat: { id: 42, type: 'private' } };
    const policy = new TelegramOwnerPolicy(42);
    expect(policy.authorizeCallback({ from: { id: 42, is_bot: false }, message }).allowed).toBe(true);
    expect(policy.authorizeCallback({ from: { id: 7, is_bot: false }, message }).allowed).toBe(false);
  });

  it('rejects invalid or conflicting destination restrictions and implicit network access', () => {
    const opts = { botToken: 'synthetic', fetch: vi.fn() };
    for (const ownerUserId of [null, '', 0, 2 ** 52, '42x']) {
      expect(() => new FetchTelegramBotApiTransport({ ...opts, ownerUserId })).toThrow();
    }
    expect(() => new FetchTelegramBotApiTransport({ ...opts, ownerUserId: 42, allowedChatId: 7 })).toThrow();
    expect(() => new FetchTelegramBotApiTransport({ botToken: 'synthetic' })).toThrow();
    expect(opts.fetch).not.toHaveBeenCalled();
  });

  it('does not start another request after shutdown', async () => {
    const fetch = vi.fn();
    const transport = new FetchTelegramBotApiTransport({ botToken: 'synthetic', fetch });
    transport.shutdown();
    await transport.sendMessage({ chatId: 42, text: 'test' });
    await transport.answerCallbackQuery({ callbackQueryId: 'test' });
    expect(fetch).not.toHaveBeenCalled();
  });
});

it('does not confirm malformed callback results', async () => {
  const transport = new FetchTelegramBotApiTransport({
    botToken: 'synthetic', fetch: async () => makeResponse({ ok: true, result: false }),
  });
  expect(await transport.answerCallbackQuery({ callbackQueryId: 'cb' })).toEqual({
    outcome: 'ambiguous', reasonCode: 'unknown_response',
  });
});
