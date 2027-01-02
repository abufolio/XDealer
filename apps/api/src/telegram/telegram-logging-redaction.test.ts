import 'reflect-metadata';

import { Writable } from 'node:stream';

import type { DestinationStream } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApplication } from '../app.factory.js';
import { loadConfig, validateConfig } from '../config/env.js';
import { createAppLogger } from '../logging/logger.js';
import { REDACTED, redactString } from '../logging/redaction.js';
import { TelegramInboxRepository } from './telegram-inbox.repository.js';
import type { TelegramInboxRow } from './telegram-inbox.repository.js';
import type { TelegramChatRepository } from './telegram-chat.repository.js';
import { TelegramPollerService } from './telegram-poller.service.js';
import { TelegramWorkerService } from './telegram-worker.service.js';
import type { TelegramWorkerService as TelegramWorkerServiceType } from './telegram-worker.service.js';
import { TelegramWorkerRetryableError } from './telegram-failure-classifier.js';

function syntheticBotToken(id: number | string, marker: string, ending: string): string {
  const body = `${marker}${'Q'.repeat(35)}`.slice(0, 34);
  return `${id}:${body}${ending}`;
}

const BOT_TOKEN = '987654321:MARKER_BOT_TOKEN_SENTINEL_123456789';
const TOKEN_HYPHEN = syntheticBotToken(987654322, 'MARKER_HYPHEN_TOKEN_', '-');
const TOKEN_UNDERSCORE = syntheticBotToken(987654323, 'MARKER_UNDERSCORE_TOKEN_', '_');
const TOKEN_SECOND = syntheticBotToken('12345678901234567890', 'MARKER_SECOND_TOKEN_', 'Z');
const WEBHOOK_SECRET = 'marker_webhook_secret_A1';

const SECRET_HEADER_SENTINEL = 'marker_header_secret_A1';
const WRONG_SECRET_SENTINEL = 'marker_wrong_secret_A1';
const AUTH_SENTINEL = 'Bearer marker_authorization_token_A1';
const COOKIE_SENTINEL = 'session=marker_cookie_A1';
const URL_QUERY_SENTINEL = 'marker_url_query_secret_A1';
const RAW_BODY_SENTINEL = 'marker_raw_body_A1';
const MESSAGE_TEXT_SENTINEL = 'marker_message_text_A1';
const CALLBACK_DATA_SENTINEL = 'marker_callback_data_A1';
const CALLBACK_QUERY_ID_SENTINEL = 'marker_callback_query_id_A1';
const PHONE_SENTINEL = '+998901112233';
const CONTACT_NAME_SENTINEL = 'marker_contact_name_A1';
const USER_NAME_SENTINEL = 'marker_user_name_A1';
const USERNAME_SENTINEL = 'marker_username_A1';
const CHAT_TITLE_SENTINEL = 'marker_chat_title_A1';
const TRANSPORT_SECRET_SENTINEL = 'marker_transport_secret_A1';
const PROCESSING_SECRET_SENTINEL = 'marker_processing_secret_A1';
const POLLER_SECRET_SENTINEL = 'marker_poller_secret_A1';
const DB_SECRET_SENTINEL = 'marker_db_secret_A1';
const INIT_DATA_SENTINEL = 'marker_init_data_A1';
const OUTER_ERROR_SENTINEL = 'marker_outer_secret_A1';
const INNER_CAUSE_SENTINEL = 'marker_inner_secret_A1';
const SERIALIZED_ERROR_SENTINEL = 'marker_serialized_secret_A1';
const UPDATE_ID_SENTINEL = 778899001122;
const TELEGRAM_ID_SENTINEL = 887766554433221;

const BASE_ENV: Record<string, string> = {
  NODE_ENV: 'development',
  PORT: '4000',
  API_BASE_URL: 'http://localhost:4000',
  WEB_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
  LOG_LEVEL: 'info',
  TELEGRAM_ENABLED: 'true',
  TELEGRAM_BOT_TOKEN: BOT_TOKEN,
  TELEGRAM_WEBHOOK_SECRET: WEBHOOK_SECRET,
};

function capture(): { lines: string[]; stream: DestinationStream; clear: () => void } {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(String(chunk));
      callback();
    },
  });
  return {
    lines,
    stream: stream as unknown as DestinationStream,
    clear: () => {
      lines.length = 0;
    },
  };
}

function loggerWithCapture(): {
  lines: string[];
  clear: () => void;
  log: ReturnType<typeof createAppLogger>;
} {
  const config = validateConfig(BASE_ENV);
  const { lines, stream, clear } = capture();
  return { lines, clear, log: createAppLogger(config, stream) };
}

function parse(line: string | undefined): Record<string, unknown> {
  return JSON.parse(line ?? '{}') as Record<string, unknown>;
}

function expectNoSentinels(serialized: string, markers: readonly string[]): void {
  for (const marker of markers) {
    expect(serialized.includes(marker), `sensitive marker leaked: ${marker}`).toBe(false);
  }
}

function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function logSerialized(emit: (log: ReturnType<typeof createAppLogger>) => void): string {
  const { lines, log } = loggerWithCapture();
  emit(log);
  expect(lines.length, 'expected at least one captured log line').toBeGreaterThan(0);
  return lines.join('');
}

function safeSerialize(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) =>
    typeof entry === 'bigint' ? entry.toString() : entry,
  );
}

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

function makeInbox(overrides: Record<string, unknown> = {}) {
  const row = baseRow();
  const inbox = {
    claimNext: vi.fn().mockResolvedValue(row),
    reclaimExpired: vi.fn().mockResolvedValue(null),
    findById: vi.fn().mockResolvedValue(row),
    renewLease: vi.fn().mockResolvedValue(true),
    completeWithDomain: vi.fn().mockResolvedValue(undefined),
    fail: vi.fn().mockResolvedValue(true),
    ignore: vi.fn().mockResolvedValue(true),
    scheduleRetry: vi.fn().mockResolvedValue(true),
    ...overrides,
  } as unknown as TelegramInboxRepository;
  return { inbox, row };
}

describe('telegram application logger redaction', () => {
  it('captures a positive control log line with operational metadata', () => {
    const { lines, log } = loggerWithCapture();

    log.log('control event emitted', {
      requestId: 'req_control',
      route: '/api/v1/health',
      status: 200,
      latencyMs: 12,
    });

    const raw = lines.join('');
    expect(raw).toContain('control event emitted');
    const entry = parse(lines[0]);
    expect(entry['level']).toBe('info');
    expect(entry['msg']).toBe('control event emitted');
    expect(entry['requestId']).toBe('req_control');
    expect(entry['route']).toBe('/api/v1/health');
    expect(entry['status']).toBe(200);
    expect(entry['latencyMs']).toBe(12);
    expect(entry['service']).toBe('xdealer-api');
  });

  it('does not log the Telegram bot token or webhook secret from config', () => {
    const { lines, log } = loggerWithCapture();

    log.log('telegram config loaded', {
      telegram: validateConfig(BASE_ENV).telegram,
      nested: { botToken: BOT_TOKEN, webhookSecret: WEBHOOK_SECRET },
    });

    const raw = lines.join('');
    expectNoSentinels(raw, [BOT_TOKEN, WEBHOOK_SECRET]);
    expect(raw).toContain(REDACTED);
    const entry = parse(lines[0]);
    const telegram = entry['telegram'] as Record<string, unknown>;
    expect(telegram['enabled']).toBe(true);
    expect(telegram['pollerEnabled']).toBe(false);
    expect(telegram['botToken']).toBe(REDACTED);
    expect(telegram['webhookSecret']).toBe(REDACTED);
    expect(entry['msg']).toBe('telegram config loaded');
  });

  it('redacts webhook secret, authorization and cookie header fields', () => {
    const { lines, log } = loggerWithCapture();

    log.warn('webhook rejected', {
      requestId: 'req_headers',
      status: 401,
      headers: {
        'X-Telegram-Bot-Api-Secret-Token': SECRET_HEADER_SENTINEL,
        authorization: AUTH_SENTINEL,
        cookie: COOKIE_SENTINEL,
      },
    });

    const raw = lines.join('');
    expectNoSentinels(raw, [SECRET_HEADER_SENTINEL, AUTH_SENTINEL, COOKIE_SENTINEL]);
    expect(raw).toContain(REDACTED);
    const entry = parse(lines[0]);
    expect(entry['requestId']).toBe('req_headers');
    expect(entry['status']).toBe(401);
    expect(entry['msg']).toBe('webhook rejected');
  });

  it('redacts sensitive URL query parameters in free-text messages', () => {
    const { lines, log } = loggerWithCapture();

    log.warn(
      `rejected GET /api/v1/telegram/webhook?token=${URL_QUERY_SENTINEL}&route=webhook`,
    );

    const raw = lines.join('');
    expectNoSentinels(raw, [URL_QUERY_SENTINEL]);
    expect(raw).toContain(REDACTED);
    expect(raw).toContain('route=webhook');
  });

  it('redacts nested exception messages and omits nested causes', () => {
    const { lines, log } = loggerWithCapture();
    const error = new Error(`outer password=${OUTER_ERROR_SENTINEL}`, {
      cause: new Error(`inner token=${INNER_CAUSE_SENTINEL}`),
    });

    log.error(
      'Request failed',
      {
        requestId: 'req_error',
        method: 'POST',
        route: '/api/v1/telegram/webhook',
        status: 500,
        code: 'INTERNAL_ERROR',
      },
      error,
    );

    const raw = lines.join('');
    expectNoSentinels(raw, [OUTER_ERROR_SENTINEL, INNER_CAUSE_SENTINEL]);
    expect(raw).toContain(REDACTED);
    const entry = parse(lines[0]);
    expect(entry['level']).toBe('error');
    expect(entry['msg']).toBe('Request failed');
    expect(entry['requestId']).toBe('req_error');
    expect(entry['status']).toBe(500);
    const err = entry['err'] as Record<string, unknown>;
    expect(err['name']).toBe('Error');
    expect(String(err['message'])).toContain(REDACTED);
    expect(typeof err['stack']).toBe('string');
  });

  it('redacts serialized error objects and nested header values', () => {
    const { lines, log } = loggerWithCapture();

    log.error('failure', {
      requestId: 'req_serialized',
      route: '/api/v1/telegram/webhook',
      error: new Error(`serialized secret=${SERIALIZED_ERROR_SENTINEL}`),
      meta: {
        headers: { authorization: AUTH_SENTINEL },
        body: { initData: INIT_DATA_SENTINEL },
      },
    });

    const raw = lines.join('');
    expectNoSentinels(raw, [
      SERIALIZED_ERROR_SENTINEL,
      AUTH_SENTINEL,
      INIT_DATA_SENTINEL,
    ]);
    expect(raw).toContain(REDACTED);
    const entry = parse(lines[0]);
    expect(entry['requestId']).toBe('req_serialized');
    expect(entry['route']).toBe('/api/v1/telegram/webhook');
    expect(entry['msg']).toBe('failure');
  });

  it('redacts a synthetic Telegram bot token and Bot API URL from free-text log messages', () => {
    const { lines, log } = loggerWithCapture();

    log.warn(
      `telegram transport failed: https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`,
    );
    log.error('raw token appeared', new Error(`raw ${BOT_TOKEN} rejected`));

    const raw = lines.join('');
    expect(raw).not.toContain(BOT_TOKEN);
    expect(raw).toContain(REDACTED);
  });
});

describe('telegram bot token redaction coverage', () => {
  it('redacts a standalone synthetic Telegram token', () => {
    const raw = logSerialized((log) => log.warn(BOT_TOKEN));

    expectNoSentinels(raw, [BOT_TOKEN, 'MARKER_BOT_TOKEN_SENTINEL']);
    expect(parse(raw.trim())['msg']).toBe(REDACTED);
  });

  it('redacts a token inside ordinary log text and keeps surrounding text', () => {
    const raw = logSerialized((log) => log.warn(`login failed for ${BOT_TOKEN} at 12:30`));

    expectNoSentinels(raw, [BOT_TOKEN, 'MARKER_BOT_TOKEN_SENTINEL']);
    expect(parse(raw.trim())['msg']).toBe(`login failed for ${REDACTED} at 12:30`);
  });

  it('redacts a token inside a Telegram Bot API URL', () => {
    const raw = logSerialized((log) =>
      log.warn(`telegram send failed: https://api.telegram.org/bot${TOKEN_SECOND}/sendMessage`),
    );

    expectNoSentinels(raw, [TOKEN_SECOND, 'MARKER_SECOND_TOKEN_']);
    expect(parse(raw.trim())['msg']).toBe(
      `telegram send failed: https://api.telegram.org/bot${REDACTED}/sendMessage`,
    );
  });

  it('redacts a token inside a Telegram file API URL', () => {
    const raw = logSerialized((log) =>
      log.warn(`download failed: https://api.telegram.org/file/bot${BOT_TOKEN}/documents/file_1.pdf`),
    );

    expectNoSentinels(raw, [BOT_TOKEN, 'MARKER_BOT_TOKEN_SENTINEL']);
    expect(parse(raw.trim())['msg']).toBe(
      `download failed: https://api.telegram.org/file/bot${REDACTED}/documents/file_1.pdf`,
    );
  });

  it('redacts a token in an Error message', () => {
    const raw = logSerialized((log) =>
      log.error('handler failed', new Error(`upstream rejected ${BOT_TOKEN}`)),
    );

    expectNoSentinels(raw, [BOT_TOKEN, 'MARKER_BOT_TOKEN_SENTINEL']);
    const entry = parse(raw.trim());
    expect(entry['msg']).toBe('handler failed');
    const err = entry['err'] as Record<string, unknown>;
    expect(err['message']).toBe(`upstream rejected ${REDACTED}`);
  });

  it('redacts tokens in a serialized Error stack', () => {
    const error = new Error('stack probe');
    error.stack = `Error: stack probe ${TOKEN_HYPHEN}\n    at handler (${BOT_TOKEN})`;
    const raw = logSerialized((log) => log.error('stack probe', error));

    expectNoSentinels(raw, [
      TOKEN_HYPHEN,
      'MARKER_HYPHEN_TOKEN_',
      BOT_TOKEN,
      'MARKER_BOT_TOKEN_SENTINEL',
    ]);
    const err = parse(raw.trim())['err'] as Record<string, unknown>;
    expect(String(err['stack'])).toContain('at handler');
    expect(String(err['stack'])).toContain(REDACTED);
  });

  it('redacts a valid-format token that ends with a hyphen', () => {
    const raw = logSerialized((log) => log.warn(`value ${TOKEN_HYPHEN}, done`));

    expectNoSentinels(raw, [TOKEN_HYPHEN, 'MARKER_HYPHEN_TOKEN_']);
    expect(parse(raw.trim())['msg']).toBe(`value ${REDACTED}, done`);
  });

  it('redacts a valid-format token that ends with an underscore', () => {
    const raw = logSerialized((log) => log.warn(`value ${TOKEN_UNDERSCORE}; done`));

    expectNoSentinels(raw, [TOKEN_UNDERSCORE, 'MARKER_UNDERSCORE_TOKEN_']);
    expect(parse(raw.trim())['msg']).toBe(`value ${REDACTED}; done`);
  });

  it('redacts multiple different tokens in one message', () => {
    const raw = logSerialized((log) => log.warn(`${BOT_TOKEN} and ${TOKEN_SECOND}`));

    expectNoSentinels(raw, [
      BOT_TOKEN,
      'MARKER_BOT_TOKEN_SENTINEL',
      TOKEN_SECOND,
      'MARKER_SECOND_TOKEN_',
    ]);
    expect(parse(raw.trim())['msg']).toBe(`${REDACTED} and ${REDACTED}`);
  });

  it('redacts a repeated token in the same message', () => {
    const raw = logSerialized((log) =>
      log.warn(`retry ${TOKEN_UNDERSCORE} then ${TOKEN_UNDERSCORE}`),
    );

    expectNoSentinels(raw, [TOKEN_UNDERSCORE, 'MARKER_UNDERSCORE_TOKEN_']);
    const message = String(parse(raw.trim())['msg']);
    expect(message.split(REDACTED)).toHaveLength(3);
    expect(message).toBe(`retry ${REDACTED} then ${REDACTED}`);
  });

  it('redacts a token in multiline text and keeps other lines', () => {
    const raw = logSerialized((log) => log.warn(`first line\n${TOKEN_SECOND}\nthird line`));

    expectNoSentinels(raw, [TOKEN_SECOND, 'MARKER_SECOND_TOKEN_']);
    expect(parse(raw.trim())['msg']).toBe(`first line\n${REDACTED}\nthird line`);
  });

  it('redacts tokens surrounded by punctuation and keeps the punctuation', () => {
    const raw = logSerialized((log) =>
      log.warn(`(${TOKEN_HYPHEN}), "${TOKEN_UNDERSCORE}"; ${BOT_TOKEN}!`),
    );

    expectNoSentinels(raw, [
      TOKEN_HYPHEN,
      'MARKER_HYPHEN_TOKEN_',
      TOKEN_UNDERSCORE,
      'MARKER_UNDERSCORE_TOKEN_',
      BOT_TOKEN,
      'MARKER_BOT_TOKEN_SENTINEL',
    ]);
    expect(parse(raw.trim())['msg']).toBe(`(${REDACTED}), "${REDACTED}"; ${REDACTED}!`);
  });

  it('keeps redaction idempotent', () => {
    const once = redactString(`token ${TOKEN_HYPHEN} and ${BOT_TOKEN}`);

    expect(redactString(once)).toBe(once);
    const raw = logSerialized((log) => log.warn(once));
    expect(parse(raw.trim())['msg']).toBe(once);
    expectNoSentinels(raw, [TOKEN_HYPHEN, 'MARKER_HYPHEN_TOKEN_', BOT_TOKEN]);
  });

  it('preserves ordinary non-sensitive log text', () => {
    const message = 'worker cycle completed in 42ms route=/api/v1/health';
    const raw = logSerialized((log) => log.log(message));

    expect(parse(raw.trim())['msg']).toBe(message);
    expect(raw).not.toContain(REDACTED);
  });

  it('preserves timestamps and unrelated identifiers', () => {
    const message =
      'event at 2026-12-28T12:34:56Z id req_7f3a9c2e-1b2d-4e5f-8a9b-0c1d2e3f4a5b count 9876543210';
    const raw = logSerialized((log) => log.log(message));

    expect(parse(raw.trim())['msg']).toBe(message);
    expect(raw).not.toContain(REDACTED);
  });

  it('redacts mixed existing secret types and Telegram tokens together', () => {
    const raw = logSerialized((log) =>
      log.warn(
        `password=marker_password_A1 ${BOT_TOKEN} Bearer marker_bearer_A1 token=marker_token_assignment_A1`,
      ),
    );

    expectNoSentinels(raw, [
      'marker_password_A1',
      BOT_TOKEN,
      'MARKER_BOT_TOKEN_SENTINEL',
      'marker_bearer_A1',
      'marker_token_assignment_A1',
    ]);
    expect(raw).toContain(REDACTED);
  });

  it('handles long benign text without pathological behavior', () => {
    const text = 'ordinary log text without secrets '.repeat(50);
    const raw = logSerialized((log) => log.warn(text));

    expect(parse(raw.trim())['msg']).toBe(text);
    expect(raw).not.toContain(REDACTED);
    expect(redactString(text.repeat(100))).toBe(text.repeat(2).slice(0, 2000) + '[truncated]');
  });
});

describe('telegram webhook logging paths', () => {
  let app: Awaited<ReturnType<typeof createApplication>>;
  let base = '';
  const held = capture();
  let lines: string[];

  beforeAll(async () => {
    const config = loadConfig(BASE_ENV);
    const logger = createAppLogger(config, held.stream);
    app = await createApplication(config, logger, { testMode: true });
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    if (typeof address !== 'object' || address === null) {
      throw new Error('expected bound address');
    }
    base = `http://127.0.0.1:${address.port}`;
    lines = held.lines;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    held.clear();
  });

  function updateBody(extra: Record<string, unknown>): string {
    return JSON.stringify({ update_id: UPDATE_ID_SENTINEL, ...extra });
  }

  function privateMessage(text: string, extra: Record<string, unknown> = {}): string {
    return updateBody({
      message: {
        from: {
          id: TELEGRAM_ID_SENTINEL,
          first_name: USER_NAME_SENTINEL,
          username: USERNAME_SENTINEL,
        },
        chat: {
          id: TELEGRAM_ID_SENTINEL,
          type: 'private',
          title: CHAT_TITLE_SENTINEL,
        },
        text,
        ...extra,
      },
    });
  }

  it('positive control: logs an operational request event for a normal API request', async () => {
    const response = await fetch(`${base}/api/v1/health`);
    expect(response.status).toBe(200);
    await flush();

    const serialized = lines.join('');
    expect(serialized).toContain('Request completed');
    const entries = lines.map((line) => parse(line));
    const completed = entries.find((entry) => entry['msg'] === 'Request completed');
    expect(completed).toBeDefined();
    expect(completed?.['route']).toBe('/api/v1/health');
    expect(completed?.['status']).toBe(200);
  });

  it('logs accepted webhook metadata without headers, body, query secret or identifiers', async () => {
    const spy = vi
      .spyOn(TelegramInboxRepository.prototype, 'acceptUpdate')
      .mockResolvedValue({ accepted: true, row: { status: 'received' } as never });
    try {
      const response = await fetch(
        `${base}/api/v1/telegram/webhook?token=${URL_QUERY_SENTINEL}`,
        {
          method: 'POST',
          headers: {
            'X-Telegram-Bot-Api-Secret-Token': WEBHOOK_SECRET,
            Authorization: AUTH_SENTINEL,
            'Content-Type': 'application/json',
          },
          body: privateMessage('/start'),
        },
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
      await flush();

      expect(spy).toHaveBeenCalledTimes(1);
      const serialized = lines.join('');
      expect(serialized).toContain('Request completed');
      expectNoSentinels(serialized, [
        WEBHOOK_SECRET,
        AUTH_SENTINEL,
        URL_QUERY_SENTINEL,
        USER_NAME_SENTINEL,
        USERNAME_SENTINEL,
        CHAT_TITLE_SENTINEL,
        BOT_TOKEN,
        String(TELEGRAM_ID_SENTINEL),
        String(UPDATE_ID_SENTINEL),
      ]);
      const completed = lines
        .map((line) => parse(line))
        .find((entry) => entry['msg'] === 'Request completed');
      expect(completed?.['method']).toBe('POST');
      expect(completed?.['route']).toBe('/api/v1/telegram/webhook');
      expect(completed?.['status']).toBe(200);
      expect(typeof completed?.['requestId']).toBe('string');
      expect(typeof completed?.['latencyMs']).toBe('number');
    } finally {
      spy.mockRestore();
    }
  });

  it('does not log Telegram message text from an ignored update', async () => {
    const spy = vi
      .spyOn(TelegramInboxRepository.prototype, 'acceptIgnoredUpdate')
      .mockResolvedValue({ accepted: true, row: { status: 'ignored' } as never });
    try {
      const response = await fetch(`${base}/api/v1/telegram/webhook`, {
        method: 'POST',
        headers: {
          'X-Telegram-Bot-Api-Secret-Token': WEBHOOK_SECRET,
          'Content-Type': 'application/json',
        },
        body: privateMessage(MESSAGE_TEXT_SENTINEL),
      });
      expect(response.status).toBe(200);
      await flush();
      expect(spy).toHaveBeenCalledTimes(1);

      const serialized = lines.join('');
      expect(serialized).toContain('Request completed');
      expectNoSentinels(serialized, [MESSAGE_TEXT_SENTINEL, USER_NAME_SENTINEL]);
    } finally {
      spy.mockRestore();
    }
  });

  it('does not log callback query data, callback id or user names', async () => {
    const spy = vi
      .spyOn(TelegramInboxRepository.prototype, 'acceptIgnoredUpdate')
      .mockResolvedValue({ accepted: true, row: { status: 'ignored' } as never });
    try {
      const response = await fetch(`${base}/api/v1/telegram/webhook`, {
        method: 'POST',
        headers: {
          'X-Telegram-Bot-Api-Secret-Token': WEBHOOK_SECRET,
          'Content-Type': 'application/json',
        },
        body: updateBody({
          callback_query: {
            id: CALLBACK_QUERY_ID_SENTINEL,
            from: {
              id: TELEGRAM_ID_SENTINEL,
              first_name: USER_NAME_SENTINEL,
              username: USERNAME_SENTINEL,
            },
            data: CALLBACK_DATA_SENTINEL,
            message: {
              message_id: 1,
              chat: { id: TELEGRAM_ID_SENTINEL, type: 'private' },
            },
          },
        }),
      });
      expect(response.status).toBe(200);
      await flush();
      expect(spy).toHaveBeenCalledTimes(1);

      const serialized = lines.join('');
      expect(serialized).toContain('Request completed');
      expectNoSentinels(serialized, [
        CALLBACK_DATA_SENTINEL,
        CALLBACK_QUERY_ID_SENTINEL,
        USER_NAME_SENTINEL,
        USERNAME_SENTINEL,
        String(TELEGRAM_ID_SENTINEL),
      ]);
    } finally {
      spy.mockRestore();
    }
  });

  it('does not log phone numbers or contact information', async () => {
    const spy = vi
      .spyOn(TelegramInboxRepository.prototype, 'acceptUpdate')
      .mockResolvedValue({ accepted: true, row: { status: 'received' } as never });
    try {
      const response = await fetch(`${base}/api/v1/telegram/webhook`, {
        method: 'POST',
        headers: {
          'X-Telegram-Bot-Api-Secret-Token': WEBHOOK_SECRET,
          'Content-Type': 'application/json',
        },
        body: updateBody({
          message: {
            from: { id: TELEGRAM_ID_SENTINEL, first_name: USER_NAME_SENTINEL },
            chat: { id: TELEGRAM_ID_SENTINEL, type: 'private' },
            contact: {
              user_id: TELEGRAM_ID_SENTINEL,
              phone_number: PHONE_SENTINEL,
              first_name: CONTACT_NAME_SENTINEL,
            },
          },
        }),
      });
      expect(response.status).toBe(200);
      await flush();
      expect(spy).toHaveBeenCalledTimes(1);

      const serialized = lines.join('');
      expect(serialized).toContain('Request completed');
      expectNoSentinels(serialized, [
        PHONE_SENTINEL,
        CONTACT_NAME_SENTINEL,
        USER_NAME_SENTINEL,
        String(TELEGRAM_ID_SENTINEL),
      ]);
    } finally {
      spy.mockRestore();
    }
  });

  it('produces no application log for middleware-rejected invalid webhook requests', async () => {
    const acceptUpdate = vi.spyOn(TelegramInboxRepository.prototype, 'acceptUpdate');
    try {
      const cases: Array<{ response: Response; markers: string[] }> = [];

      cases.push({
        response: await fetch(`${base}/api/v1/telegram/webhook`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: privateMessage('/start'),
        }),
        markers: [WEBHOOK_SECRET],
      });

      cases.push({
        response: await fetch(`${base}/api/v1/telegram/webhook`, {
          method: 'POST',
          headers: {
            'X-Telegram-Bot-Api-Secret-Token': WRONG_SECRET_SENTINEL,
            'Content-Type': 'application/json',
          },
          body: privateMessage('/start'),
        }),
        markers: [WRONG_SECRET_SENTINEL, WEBHOOK_SECRET],
      });

      cases.push({
        response: await fetch(`${base}/api/v1/telegram/webhook`, {
          method: 'POST',
          headers: {
            'X-Telegram-Bot-Api-Secret-Token': WEBHOOK_SECRET,
            'Content-Type': 'text/plain',
          },
          body: privateMessage('/start'),
        }),
        markers: [WEBHOOK_SECRET, MESSAGE_TEXT_SENTINEL],
      });

      cases.push({
        response: await fetch(`${base}/api/v1/telegram/webhook`, {
          method: 'POST',
          headers: {
            'X-Telegram-Bot-Api-Secret-Token': WEBHOOK_SECRET,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ update_id: 1, pad: RAW_BODY_SENTINEL.repeat(4000) }),
        }),
        markers: [WEBHOOK_SECRET, RAW_BODY_SENTINEL],
      });

      cases.push({
        response: await fetch(`${base}/api/v1/telegram/webhook`, {
          method: 'POST',
          headers: {
            'X-Telegram-Bot-Api-Secret-Token': WEBHOOK_SECRET,
            'Content-Type': 'application/json',
          },
          body: `{invalid json ${RAW_BODY_SENTINEL}`,
        }),
        markers: [WEBHOOK_SECRET, RAW_BODY_SENTINEL],
      });

      expect(cases.map((entry) => entry.response.status)).toEqual([401, 401, 415, 413, 400]);
      for (const entry of cases) {
        const text = await entry.response.text();
        expectNoSentinels(text, entry.markers);
      }
      await flush();
      expect(acceptUpdate).not.toHaveBeenCalled();
      expect(lines).toHaveLength(0);
    } finally {
      acceptUpdate.mockRestore();
    }
  });

  it('logs a sanitized warning when database acceptance is unavailable', async () => {
    const spy = vi
      .spyOn(TelegramInboxRepository.prototype, 'acceptUpdate')
      .mockRejectedValue(new Error(`connection refused token=${DB_SECRET_SENTINEL}`));
    try {
      const response = await fetch(`${base}/api/v1/telegram/webhook`, {
        method: 'POST',
        headers: {
          'X-Telegram-Bot-Api-Secret-Token': WEBHOOK_SECRET,
          'Content-Type': 'application/json',
        },
        body: privateMessage('/start'),
      });
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({
        error: { code: 'TELEGRAM_ACCEPTANCE_UNAVAILABLE' },
      });
      await flush();

      const serialized = lines.join('');
      expect(serialized).toContain('Request answered with a fixed body');
      expectNoSentinels(serialized, [
        DB_SECRET_SENTINEL,
        WEBHOOK_SECRET,
        USER_NAME_SENTINEL,
        String(TELEGRAM_ID_SENTINEL),
      ]);
      const entry = lines
        .map((line) => parse(line))
        .find((item) => item['msg'] === 'Request answered with a fixed body');
      expect(entry?.['level']).toBe('warn');
      expect(entry?.['method']).toBe('POST');
      expect(entry?.['route']).toBe('/api/v1/telegram/webhook');
      expect(entry?.['status']).toBe(503);
      expect(typeof entry?.['requestId']).toBe('string');
    } finally {
      spy.mockRestore();
    }
  });

  it('logs a redacted error for unexpected webhook failures', async () => {
    const spy = vi
      .spyOn(TelegramInboxRepository.prototype, 'acceptUpdate')
      .mockRejectedValue(
        new Error(
          `database failed token=${DB_SECRET_SENTINEL} initData=${INIT_DATA_SENTINEL}`,
        ),
      );
    try {
      const response = await fetch(`${base}/api/v1/telegram/webhook`, {
        method: 'POST',
        headers: {
          'X-Telegram-Bot-Api-Secret-Token': WEBHOOK_SECRET,
          Authorization: AUTH_SENTINEL,
          'Content-Type': 'application/json',
        },
        body: privateMessage('/start'),
      });
      expect(response.status).toBe(500);
      const responseText = await response.text();
      expectNoSentinels(responseText, [DB_SECRET_SENTINEL, INIT_DATA_SENTINEL]);
      await flush();

      const serialized = lines.join('');
      expect(serialized).toContain('Request failed');
      expectNoSentinels(serialized, [
        DB_SECRET_SENTINEL,
        INIT_DATA_SENTINEL,
        AUTH_SENTINEL,
        WEBHOOK_SECRET,
        USER_NAME_SENTINEL,
      ]);
      const entry = lines
        .map((line) => parse(line))
        .find((item) => item['msg'] === 'Request failed');
      expect(entry?.['level']).toBe('error');
      expect(entry?.['method']).toBe('POST');
      expect(entry?.['route']).toBe('/api/v1/telegram/webhook');
      expect(entry?.['status']).toBe(500);
      expect(entry?.['code']).toBe('INTERNAL_ERROR');
      expect(typeof entry?.['requestId']).toBe('string');
      const err = entry?.['err'] as Record<string, unknown> | undefined;
      expect(String(err?.['message'])).toContain(REDACTED);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('telegram worker and poller logging paths', () => {
  it('logs only a fixed safe code when post-commit transport fails', async () => {
    const { inbox } = makeInbox({
      completeWithDomain: vi.fn().mockResolvedValue({
        replyPlan: {
          kind: 'sendMessage',
          message: { chatId: 42, text: MESSAGE_TEXT_SENTINEL },
        },
      }),
    });
    const chat = {} as TelegramChatRepository;
    const logged: string[] = [];
    const { lines, log } = loggerWithCapture();
    const transport = {
      sendMessage: vi
        .fn()
        .mockRejectedValue(new Error(`transport token=${TRANSPORT_SECRET_SENTINEL}`)),
      answerCallbackQuery: vi.fn(),
    };
    const worker = new TelegramWorkerService(inbox, chat, {
      workerId: 'worker-1',
      handler: async () => undefined,
      transport,
      log: (message) => {
        logged.push(message);
        log.log(message);
      },
    });

    const result = await worker.runOnce();

    expect(result.kind).toBe('processed');
    expect(inbox.scheduleRetry).not.toHaveBeenCalled();
    expect(inbox.fail).not.toHaveBeenCalled();
    expect(logged).toEqual(['telegram_post_commit_transport_exception']);
    const serialized = lines.join('');
    expect(serialized).toContain('telegram_post_commit_transport_exception');
    expectNoSentinels(serialized, [
      TRANSPORT_SECRET_SENTINEL,
      MESSAGE_TEXT_SENTINEL,
      String(TELEGRAM_ID_SENTINEL),
    ]);
  });

  it('returns a safe failure code and no sensitive logs for worker processing failures', async () => {
    const { inbox } = makeInbox({
      completeWithDomain: vi
        .fn()
        .mockRejectedValue(new Error(`processing failed token=${PROCESSING_SECRET_SENTINEL}`)),
    });
    const logged: string[] = [];
    const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, {
      workerId: 'worker-1',
      handler: async () => undefined,
      jitter: () => 0,
      log: (message) => logged.push(message),
    });

    const result = await worker.runOnce();

    expect(result).toEqual({ kind: 'failed', errorCode: 'telegram_processing_failed' });
    expect(inbox.claimNext).toHaveBeenCalledTimes(1);
    expect(inbox.fail).toHaveBeenCalledTimes(1);
    expect(vi.mocked(inbox.fail).mock.calls[0]?.[0]).toMatchObject({
      errorCode: 'telegram_processing_failed',
    });
    expect(safeSerialize(vi.mocked(inbox.fail).mock.calls)).not.toContain(
      PROCESSING_SECRET_SENTINEL,
    );
    expect(logged).toHaveLength(0);
    expect(JSON.stringify(logged)).not.toContain(PROCESSING_SECRET_SENTINEL);
  });

  it('returns a safe retry result and no sensitive logs for retryable failures', async () => {
    const { inbox } = makeInbox({
      completeWithDomain: vi
        .fn()
        .mockRejectedValue(new TelegramWorkerRetryableError('telegram_processing_failed', 3)),
    });
    const logged: string[] = [];
    const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, {
      workerId: 'worker-1',
      handler: async () => undefined,
      jitter: () => 0,
      log: (message) => logged.push(message),
    });

    const result = await worker.runOnce();

    expect(result).toEqual({ kind: 'retry_scheduled', delaySeconds: 3 });
    expect(inbox.scheduleRetry).toHaveBeenCalledTimes(1);
    expect(vi.mocked(inbox.scheduleRetry).mock.calls[0]?.[0]).toMatchObject({
      delaySeconds: 3,
      errorCode: 'telegram_processing_failed',
    });
    expect(logged).toHaveLength(0);
  });

  it('returns a safe terminal failure result without logging sensitive error text', async () => {
    const row = baseRow({ attemptCount: 5 });
    const { inbox } = makeInbox({
      claimNext: vi.fn().mockResolvedValue(row),
      completeWithDomain: vi
        .fn()
        .mockRejectedValue(new Error(`terminal token=${PROCESSING_SECRET_SENTINEL}`)),
    });
    const logged: string[] = [];
    const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, {
      workerId: 'worker-1',
      handler: async () => undefined,
      jitter: () => 0,
      log: (message) => logged.push(message),
    });

    const result = await worker.runOnce();

    expect(result).toEqual({ kind: 'failed', errorCode: 'telegram_processing_failed' });
    expect(inbox.fail).toHaveBeenCalledTimes(1);
    expect(inbox.scheduleRetry).not.toHaveBeenCalled();
    expect(safeSerialize(vi.mocked(inbox.fail).mock.calls)).not.toContain(
      PROCESSING_SECRET_SENTINEL,
    );
    expect(logged).toHaveLength(0);
  });

  it('handles poller lifecycle failures without emitting sensitive logs', async () => {
    const inbox = {
      finalizeExhausted: vi
        .fn()
        .mockRejectedValue(new Error(`db down token=${POLLER_SECRET_SENTINEL}`)),
      claimNext: vi.fn(),
      reclaimExpired: vi.fn(),
      cleanupTerminal: vi.fn(),
    } as unknown as TelegramInboxRepository;
    const chat = { cleanupExpiredChats: vi.fn() } as unknown as TelegramChatRepository;
    const worker = {
      runOnce: vi.fn().mockResolvedValue({ kind: 'idle' }),
    } as unknown as TelegramWorkerServiceType;
    const sleeps: number[] = [];
    const sleep = (ms: number, signal?: AbortSignal) =>
      new Promise<void>((resolve) => {
        sleeps.push(ms);
        if (signal?.aborted) {
          resolve();
          return;
        }
        signal?.addEventListener('abort', () => resolve(), { once: true });
      });
    const { lines, log } = loggerWithCapture();
    const poller = new TelegramPollerService(inbox, chat, {
      handlerAvailable: () => true,
      workerFactory: () => worker,
      sleep,
      jitter: () => 0,
    });

    await poller.start();
    try {
      await vi.waitFor(() => expect(sleeps).toEqual([1000]));
      expect(sleeps.length).toBeGreaterThan(0);
      expect(sleeps[0]).toBe(1000);
      expect(poller.getStatus().infrastructureFailureCount).toBeGreaterThanOrEqual(1);
      expect(inbox.finalizeExhausted).toHaveBeenCalled();
      expect(worker.runOnce).not.toHaveBeenCalled();
    } finally {
      await poller.stop();
    }

    expect(poller.state).toBe('stopped');
    expect(lines).toHaveLength(0);
    log.warn('poller stopped', poller.getStatus());
    expect(lines).toHaveLength(1);
    expect(JSON.stringify(lines)).not.toContain(POLLER_SECRET_SENTINEL);
  });
});

describe('Telegram credential boundaries in serialized diagnostics', () => {
  it.each([
    ['bearer', 'Bearer ' + BOT_TOKEN],
    ['encoded file path', encodeURIComponent('https://api.telegram.org/file/bot' + TOKEN_HYPHEN + '/x')],
    ['encoded punctuation', TOKEN_HYPHEN.replaceAll('_', '%5F').replace('-', '%2D')],
    ['encoded separator', BOT_TOKEN.replace(':', '%3a')],
    ['adjacent tokens', BOT_TOKEN + '-' + TOKEN_SECOND],
    ['truncation', 'x'.repeat(1970) + ' ' + BOT_TOKEN],
  ])('withholds the whole secret for %s', (_, input) => {
    const raw = logSerialized(log => log.warn(input));
    expectNoSentinels(raw, ['MARKER_', 'BOT_TOKEN_SENTINEL', 'SECOND_TOKEN', 'HYPHEN_TOKEN']);
    expect(raw).toContain(REDACTED);
    const message = redactString(input);
    expect(redactString(message)).toBe(message);
  });

  it('scrubs error names and diagnostic keys before serialization', () => {
    const err = new Error('safe');
    err.name = BOT_TOKEN;
    const raw = logSerialized(log => log.error('operation failed', err, { [TOKEN_SECOND]: 'safe' }));
    expectNoSentinels(raw, ['MARKER_', BOT_TOKEN, TOKEN_SECOND]);
    expect(raw).toContain('operation failed');
  });

  it('keeps ordinary identifiers and bounds long input and token runs', () => {
    const id = 'robot123:' + 'x'.repeat(35);
    expect(redactString(id)).toBe(id);
    expect(redactString('x'.repeat(100_000))).toBe('x'.repeat(2000) + '[truncated]');
    expect(redactString(BOT_TOKEN + 'x'.repeat(100_000))).toBe(REDACTED + '[truncated]');
  });
});
