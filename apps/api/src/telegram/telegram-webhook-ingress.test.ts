import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  TELEGRAM_WEBHOOK_PATH,
  TELEGRAM_WEBHOOK_RESPONSES,
  TELEGRAM_WEBHOOK_SECRET_HEADER,
  validateTelegramRawSecretHeader,
  validateTelegramWebhookIngress,
  validateTelegramWebhookMediaHeaders,
} from './telegram-webhook-ingress.js';
import type { TelegramWebhookIngressResult } from './telegram-webhook-ingress.js';

const SECRET = 'synthetic_webhook_secret_A1';
const VALID_UPDATE = JSON.stringify({
  update_id: 101,
  message: {
    from: { id: 42 },
    chat: { id: 42, type: 'private' },
    text: '/start',
  },
});

function paddedUpdate(size: number): Buffer {
  const base = Buffer.from(VALID_UPDATE, 'utf8');
  return Buffer.concat([base, Buffer.alloc(size - base.byteLength, 0x20)]);
}

function rawHeaders(pairs: readonly (readonly [string, string])[]): string[] {
  return pairs.flatMap(([name, value]) => [name, value]);
}

function validHeaders(extra: readonly (readonly [string, string])[] = []): string[] {
  return rawHeaders([
    [TELEGRAM_WEBHOOK_SECRET_HEADER, SECRET],
    ['Content-Type', 'application/json'],
    ...extra,
  ]);
}

function streamOfBuffer(buffer: Buffer): Readable {
  let pushed = false;
  return new Readable({
    read() {
      if (!pushed) {
        pushed = true;
        this.push(buffer);
        this.push(null);
      }
    },
  });
}

function trackedStream(buffer: Buffer): { stream: Readable; wasRead: () => boolean } {
  let read = false;
  let pushed = false;
  const stream = new Readable({
    read() {
      read = true;
      if (!pushed) {
        pushed = true;
        this.push(buffer);
        this.push(null);
      }
    },
  });
  return { stream, wasRead: () => read };
}

async function runIngress(
  headers: string[],
  body: Buffer,
  configuredSecret: string | null = SECRET,
): Promise<TelegramWebhookIngressResult> {
  return validateTelegramWebhookIngress({
    rawHeaders: headers,
    body: streamOfBuffer(body),
    configuredSecret: configuredSecret === null ? undefined : configuredSecret,
  });
}

describe('raw webhook secret header validation', () => {
  it('accepts exactly one matching header with a case-insensitive header name', () => {
    expect(validateTelegramRawSecretHeader(SECRET, [TELEGRAM_WEBHOOK_SECRET_HEADER, SECRET])).toEqual({
      ok: true,
    });
    expect(validateTelegramRawSecretHeader(SECRET, ['x-telegram-bot-api-secret-token', SECRET])).toEqual({
      ok: true,
    });
    expect(validateTelegramRawSecretHeader(SECRET, ['X-TELEGRAM-BOT-API-SECRET-TOKEN', SECRET])).toEqual({
      ok: true,
    });
  });

  it('rejects missing, empty, malformed, incorrect and comma-combined values', () => {
    const cases: readonly (readonly string[])[] = [
      ['Content-Type', 'application/json'],
      [TELEGRAM_WEBHOOK_SECRET_HEADER, ''],
      [TELEGRAM_WEBHOOK_SECRET_HEADER, '   '],
      [TELEGRAM_WEBHOOK_SECRET_HEADER, 'wrong-secret'],
      [TELEGRAM_WEBHOOK_SECRET_HEADER, `${SECRET},${SECRET}`],
      [TELEGRAM_WEBHOOK_SECRET_HEADER, `${SECRET} `],
      [TELEGRAM_WEBHOOK_SECRET_HEADER, ` ${SECRET}`],
      [TELEGRAM_WEBHOOK_SECRET_HEADER, 'bad secret'],
      [TELEGRAM_WEBHOOK_SECRET_HEADER, 'a'.repeat(257)],
      [TELEGRAM_WEBHOOK_SECRET_HEADER, 'bad.secret'],
      [TELEGRAM_WEBHOOK_SECRET_HEADER, 'секрет'],
      [TELEGRAM_WEBHOOK_SECRET_HEADER],
    ];
    for (const headers of cases) {
      const result = validateTelegramRawSecretHeader(SECRET, headers);
      expect(result.ok).toBe(false);
      expect(JSON.stringify(result)).not.toContain(SECRET);
    }
  });

  it('rejects duplicate identical, different and mixed-case header occurrences', () => {
    const cases: readonly (readonly string[])[] = [
      [TELEGRAM_WEBHOOK_SECRET_HEADER, SECRET, TELEGRAM_WEBHOOK_SECRET_HEADER, SECRET],
      [TELEGRAM_WEBHOOK_SECRET_HEADER, SECRET, TELEGRAM_WEBHOOK_SECRET_HEADER, 'other-secret'],
      [TELEGRAM_WEBHOOK_SECRET_HEADER, SECRET, 'x-telegram-bot-api-secret-token', SECRET],
      ['X-Telegram-Bot-Api-Secret-Token', SECRET, 'X-TELEGRAM-BOT-API-SECRET-TOKEN', SECRET],
    ];
    for (const headers of cases) {
      const result = validateTelegramRawSecretHeader(SECRET, headers);
      expect(result).toEqual({ ok: false, code: 'TELEGRAM_WEBHOOK_SECRET_MALFORMED' });
      expect(JSON.stringify(result)).not.toContain(SECRET);
    }
  });

  it('does not trim, lowercase or normalize the configured or provided value', () => {
    expect(validateTelegramRawSecretHeader('ABC_123', ['X-Telegram-Bot-Api-Secret-Token', 'abc_123'])).toEqual({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_INVALID',
    });
    expect(validateTelegramRawSecretHeader(SECRET, [TELEGRAM_WEBHOOK_SECRET_HEADER, `${SECRET}\n`])).toEqual({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_MALFORMED',
    });
  });

  it('fails closed when the configured secret is missing or invalid', () => {
    expect(validateTelegramRawSecretHeader(undefined, [TELEGRAM_WEBHOOK_SECRET_HEADER, SECRET])).toEqual({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_EMPTY',
    });
    expect(validateTelegramRawSecretHeader('bad secret', [TELEGRAM_WEBHOOK_SECRET_HEADER, 'bad secret'])).toEqual({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_EMPTY',
    });
  });
});

describe('Content-Type and Content-Encoding validation', () => {
  const accepted: readonly (readonly (readonly [string, string])[])[] = [
    [['Content-Type', 'application/json']],
    [['Content-Type', 'application/json; charset=utf-8']],
    [['Content-Type', 'application/json;charset=UTF-8']],
    [['Content-Type', 'Application/JSON; Charset="utf-8"']],
    [['Content-Type', 'application/json'], ['Content-Encoding', 'identity']],
    [['Content-Type', 'application/json'], ['Content-Encoding', 'IDENTITY']],
  ];
  for (const pairs of accepted) {
    it(`accepts ${JSON.stringify(pairs)}`, () => {
      expect(validateTelegramWebhookMediaHeaders(rawHeaders(pairs))).toEqual({ ok: true });
    });
  }

  const contentTypeRejected: readonly (readonly (readonly [string, string])[])[] = [
    [],
    [['Content-Type', '']],
    [['Content-Type', 'text/plain']],
    [['Content-Type', 'application/json, application/json']],
    [['Content-Type', 'application/json; charset=latin1']],
    [['Content-Type', 'application/json; charset=']],
    [['Content-Type', 'application/json; charset=utf-8; charset=utf-8']],
    [['Content-Type', 'application/json; charset=utf-8; foo=bar']],
    [['Content-Type', 'application/json;']],
    [['Content-Type', 'application/json; charset']],
    [['Content-Type', 'application/problem+json']],
    [['Content-Type', 'application/json'], ['Content-Type', 'application/json']],
    [['Content-Type', 'application/json'], ['Content-Type', 'text/plain']],
  ];
  for (const pairs of contentTypeRejected) {
    it(`rejects Content-Type ${JSON.stringify(pairs)}`, () => {
      expect(validateTelegramWebhookMediaHeaders(rawHeaders(pairs))).toMatchObject({ ok: false });
    });
  }

  for (const encoding of ['gzip', 'deflate', 'br', 'compress', 'identity, gzip', 'gzip, identity', '']) {
    it(`rejects Content-Encoding ${JSON.stringify(encoding)}`, () => {
      expect(
        validateTelegramWebhookMediaHeaders(
          rawHeaders([
            ['Content-Type', 'application/json'],
            ['Content-Encoding', encoding],
          ]),
        ),
      ).toMatchObject({ ok: false });
    });
  }

  it('rejects duplicate Content-Encoding headers even when both say identity', () => {
    expect(
      validateTelegramWebhookMediaHeaders(
        rawHeaders([
          ['Content-Type', 'application/json'],
          ['Content-Encoding', 'identity'],
          ['content-encoding', 'identity'],
        ]),
      ),
    ).toEqual({ ok: false, reason: 'unsupported_content_encoding' });
  });
});

describe('webhook ingress validation orchestration', () => {
  it('returns accepted and directly ignored normalized results with exact safe responses', async () => {
    const accepted = await runIngress(validHeaders(), Buffer.from(VALID_UPDATE));
    expect(accepted.kind).toBe('accepted');
    expect(accepted.status).toBe(200);
    expect(accepted.response).toEqual({ status: 200, body: { ok: true } });
    if (accepted.kind === 'accepted') {
      expect(accepted.event.eventType).toBe('command.start');
      expect(accepted.event.updateId).toBe(101);
    }

    const ignoredUpdate = JSON.stringify({ update_id: 102, edited_message: { text: '/start' } });
    const ignored = await runIngress(validHeaders(), Buffer.from(ignoredUpdate));
    expect(ignored.kind).toBe('ignored');
    expect(ignored.status).toBe(200);
    expect(ignored.response).toEqual({ status: 200, body: { ok: true } });
    if (ignored.kind === 'ignored') {
      expect(ignored.ignored).toEqual({
        status: 'ignored',
        reason: 'unsupported_update_type',
        updateId: 102,
      });
    }
  });

  it('returns the exact safe 400 response for strict JSON and normalization failures', async () => {
    const duplicate = await runIngress(validHeaders(), Buffer.from('{"update_id":1,"update_id":2}'));
    expect(duplicate).toMatchObject({
      kind: 'rejected',
      status: 400,
      reason: 'invalid_json',
      response: { status: 400, body: { error: { code: 'TELEGRAM_UPDATE_INVALID', message: 'Invalid update.' } } },
    });
    const malformed = await runIngress(validHeaders(), Buffer.from('{"bad":RAW-MARKER'));
    expect(JSON.stringify(malformed)).not.toContain('RAW-MARKER');

    const invalidUpdates = [
      { update_id: 0, message: { from: { id: 1 }, chat: { id: 1, type: 'private' }, text: '/start' } },
      { update_id: -1, message: { from: { id: 1 }, chat: { id: 1, type: 'private' }, text: '/start' } },
      { update_id: 1.5, message: { from: { id: 1 }, chat: { id: 1, type: 'private' }, text: '/start' } },
      { update_id: Number.MAX_SAFE_INTEGER + 1, message: { from: { id: 1 }, chat: { id: 1, type: 'private' }, text: '/start' } },
      { update_id: '1', message: { from: { id: 1 }, chat: { id: 1, type: 'private' }, text: '/start' } },
      { update_id: 1, message: { from: { id: 1 }, chat: { id: 1, type: 'private' }, text: '/start extra' } },
    ];
    for (const update of invalidUpdates) {
      const result = await runIngress(validHeaders(), Buffer.from(JSON.stringify(update)));
      expect(result).toMatchObject({
        kind: 'rejected',
        status: 400,
        reason: 'invalid_update',
        response: { status: 400, body: { error: { code: 'TELEGRAM_UPDATE_INVALID', message: 'Invalid update.' } } },
      });
    }
  });

  it('rejects bad authentication before reading the body or parsing JSON', async () => {
    const tracked = trackedStream(Buffer.from('{"bad":RAW-BODY-MARKER'));
    const result = await validateTelegramWebhookIngress({
      rawHeaders: rawHeaders([
        [TELEGRAM_WEBHOOK_SECRET_HEADER, 'wrong-secret'],
        ['Content-Type', 'text/plain'],
        ['Content-Length', '999999'],
      ]),
      body: tracked.stream,
      configuredSecret: SECRET,
    });
    expect(result).toEqual({
      kind: 'rejected',
      status: 401,
      reason: 'authentication_failed',
      response: { status: 401, body: { error: { code: 'TELEGRAM_WEBHOOK_UNAUTHORIZED', message: 'Unauthorized.' } } },
    });
    expect(tracked.wasRead()).toBe(false);
    expect(JSON.stringify(result)).not.toContain('RAW-BODY-MARKER');
    expect(JSON.stringify(result)).not.toContain(SECRET);
    expect(JSON.stringify(result)).not.toContain('wrong-secret');
  });

  it('rejects duplicate secret headers before media validation or body reads', async () => {
    const tracked = trackedStream(paddedUpdate(65_537));
    const result = await validateTelegramWebhookIngress({
      rawHeaders: rawHeaders([
        [TELEGRAM_WEBHOOK_SECRET_HEADER, SECRET],
        ['x-telegram-bot-api-secret-token', SECRET],
        ['Content-Encoding', 'gzip'],
      ]),
      body: tracked.stream,
      configuredSecret: SECRET,
    });
    expect(result).toMatchObject({ kind: 'rejected', status: 401 });
    expect(tracked.wasRead()).toBe(false);
  });

  it('rejects unsupported media type and encoding before body reads', async () => {
    for (const headers of [
      rawHeaders([
        [TELEGRAM_WEBHOOK_SECRET_HEADER, SECRET],
        ['Content-Type', 'text/plain'],
        ['Content-Length', String(65_537)],
      ]),
      rawHeaders([
        [TELEGRAM_WEBHOOK_SECRET_HEADER, SECRET],
        ['Content-Type', 'application/json'],
        ['Content-Encoding', 'gzip'],
        ['Content-Length', String(65_537)],
      ]),
    ]) {
      const tracked = trackedStream(Buffer.from('{}'));
      const result = await validateTelegramWebhookIngress({
        rawHeaders: headers,
        body: tracked.stream,
        configuredSecret: SECRET,
      });
      expect(result).toMatchObject({
        kind: 'rejected',
        status: 415,
        reason: 'unsupported_media_type',
        response: {
          status: 415,
          body: {
            error: {
              code: 'TELEGRAM_UNSUPPORTED_MEDIA_TYPE',
              message: 'Unsupported media type.',
            },
          },
        },
      });
      expect(tracked.wasRead()).toBe(false);
    }
  });

  it('rejects a valid declared Content-Length above 65,536 before reading', async () => {
    const tracked = trackedStream(paddedUpdate(65_537));
    const result = await validateTelegramWebhookIngress({
      rawHeaders: validHeaders([['Content-Length', String(65_537)]]),
      body: tracked.stream,
      configuredSecret: SECRET,
    });
    expect(result).toEqual({
      kind: 'rejected',
      status: 413,
      reason: 'payload_too_large',
      response: { status: 413, body: { error: { code: 'TELEGRAM_PAYLOAD_TOO_LARGE', message: 'Payload too large.' } } },
    });
    expect(tracked.wasRead()).toBe(false);
  });

  it('enforces exact byte boundaries 65,535, 65,536 and 65,537', async () => {
    for (const size of [65_535, 65_536]) {
      const body = paddedUpdate(size);
      expect(body.byteLength).toBe(size);
      const result = await runIngress(validHeaders([['Content-Length', String(size)]]), body);
      expect(result).toMatchObject({ kind: 'accepted', status: 200, response: { body: { ok: true } } });
    }
    const tooLarge = await runIngress(validHeaders(), paddedUpdate(65_537));
    expect(tooLarge).toEqual({
      kind: 'rejected',
      status: 413,
      reason: 'payload_too_large',
      response: { status: 413, body: { error: { code: 'TELEGRAM_PAYLOAD_TOO_LARGE', message: 'Payload too large.' } } },
    });
  });

  it('rejects invalid content length and short bodies safely', async () => {
    const invalidLength = await runIngress(validHeaders([['Content-Length', '12x']]), Buffer.from(VALID_UPDATE));
    expect(invalidLength).toMatchObject({ kind: 'rejected', status: 400, reason: 'invalid_request' });
    const short = await runIngress(validHeaders([['Content-Length', '999']]), Buffer.from(VALID_UPDATE));
    expect(short).toMatchObject({ kind: 'rejected', status: 400, reason: 'invalid_request' });
  });

  it('fails closed when no configured secret is available', async () => {
    const result = await runIngress(validHeaders(), Buffer.from(VALID_UPDATE), null);
    expect(result).toMatchObject({
      kind: 'rejected',
      status: 401,
      response: { body: { error: { code: 'TELEGRAM_WEBHOOK_UNAUTHORIZED' } } },
    });
  });

  it('defines all exact safe response contracts and fixed messages', () => {
    expect(TELEGRAM_WEBHOOK_RESPONSES).toEqual({
      ok: { status: 200, body: { ok: true } },
      invalidUpdate: {
        status: 400,
        body: { error: { code: 'TELEGRAM_UPDATE_INVALID', message: 'Invalid update.' } },
      },
      unauthorized: {
        status: 401,
        body: { error: { code: 'TELEGRAM_WEBHOOK_UNAUTHORIZED', message: 'Unauthorized.' } },
      },
      payloadTooLarge: {
        status: 413,
        body: { error: { code: 'TELEGRAM_PAYLOAD_TOO_LARGE', message: 'Payload too large.' } },
      },
      unsupportedMediaType: {
        status: 415,
        body: {
          error: {
            code: 'TELEGRAM_UNSUPPORTED_MEDIA_TYPE',
            message: 'Unsupported media type.',
          },
        },
      },
      acceptanceUnavailable: {
        status: 503,
        body: {
          error: {
            code: 'TELEGRAM_ACCEPTANCE_UNAVAILABLE',
            message: 'Service unavailable.',
          },
        },
      },
    });
    expect(TELEGRAM_WEBHOOK_PATH).toBe('/api/v1/telegram/webhook');
    expect(Object.isFrozen(TELEGRAM_WEBHOOK_RESPONSES.ok.body)).toBe(true);
  });
});

describe('isolated loopback HTTP ingress component tests', () => {
  let server: http.Server;
  let port = 0;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      void (async () => {
        try {
          const result = await validateTelegramWebhookIngress({
            rawHeaders: req.rawHeaders,
            body: req,
            configuredSecret: SECRET,
          });
          if (!req.complete) {
            req.resume();
          }
          res.statusCode = result.response.status;
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Connection', 'close');
          res.end(JSON.stringify(result.response.body));
        } catch {
          res.statusCode = 500;
          res.end('{}');
        }
      })();
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
  });

  function postBuffer(
    body: Buffer,
    headers: Record<string, string>,
  ): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          path: TELEGRAM_WEBHOOK_PATH,
          method: 'POST',
          agent: false,
          headers: { Connection: 'close', ...headers },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer | string) => {
            chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
          });
          res.on('end', () => {
            resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') });
          });
        },
      );
      req.on('error', reject);
      req.end(body);
    });
  }

  function postChunked(
    chunks: readonly Buffer[],
    headers: Record<string, string>,
  ): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          path: TELEGRAM_WEBHOOK_PATH,
          method: 'POST',
          agent: false,
          headers: { Connection: 'close', ...headers },
        },
        (res) => {
          const responseChunks: Buffer[] = [];
          res.on('data', (chunk: Buffer | string) => {
            responseChunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
          });
          res.on('end', () => {
            resolve({
              status: res.statusCode ?? 0,
              body: Buffer.concat(responseChunks).toString('utf8'),
            });
          });
        },
      );
      req.on('error', reject);
      for (const chunk of chunks) {
        req.write(chunk);
      }
      req.end();
    });
  }

  function rawRequest(text: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const socket = net.connect(port, '127.0.0.1', () => {
        socket.write(text);
      });
      let response = '';
      socket.setEncoding('utf8');
      socket.on('data', (chunk: string) => {
        response += chunk;
      });
      socket.on('end', () => resolve(response));
      socket.on('error', reject);
      socket.setTimeout(3000, () => {
        socket.destroy();
        reject(new Error('raw request timed out'));
      });
    });
  }

  function responseBody(rawResponse: string): string {
    const split = rawResponse.indexOf('\r\n\r\n');
    return split === -1 ? '' : rawResponse.slice(split + 4);
  }

  it('accepts 65,535 and 65,536 bytes over real HTTP and returns 200 {ok:true}', async () => {
    for (const size of [65_535, 65_536]) {
      const response = await postBuffer(paddedUpdate(size), {
        [TELEGRAM_WEBHOOK_SECRET_HEADER]: SECRET,
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': String(size),
      });
      expect(response).toEqual({ status: 200, body: '{"ok":true}' });
    }
  });

  it('returns a reliable 413 for a chunked 65,537-byte webhook body', async () => {
    const body = paddedUpdate(65_537);
    const chunks = [
      body.subarray(0, 20_000),
      body.subarray(20_000, 40_000),
      body.subarray(40_000, 60_000),
      body.subarray(60_000),
    ];
    const response = await postChunked(chunks, {
      [TELEGRAM_WEBHOOK_SECRET_HEADER]: SECRET,
      'Content-Type': 'application/json',
    });
    expect(response).toEqual({
      status: 413,
      body: JSON.stringify({
        error: { code: 'TELEGRAM_PAYLOAD_TOO_LARGE', message: 'Payload too large.' },
      }),
    });
  });

  it('handles chunked split multi-byte UTF-8 across stream chunks', async () => {
    const body = Buffer.from(
      JSON.stringify({
        update_id: 900,
        message: {
          from: { id: 42 },
          chat: { id: 42, type: 'private' },
          text: 'Привет, мир! 😀 Салом!',
        },
      }),
      'utf8',
    );
    const emoji = Buffer.from('😀', 'utf8');
    const emojiStart = body.indexOf(emoji);
    const chunks = [
      body.subarray(0, emojiStart + 1),
      body.subarray(emojiStart + 1, emojiStart + 2),
      body.subarray(emojiStart + 2, emojiStart + 3),
      body.subarray(emojiStart + 3),
    ];
    const response = await postChunked(chunks, {
      [TELEGRAM_WEBHOOK_SECRET_HEADER]: SECRET,
      'Content-Type': 'application/json',
    });
    expect(response).toEqual({ status: 200, body: '{"ok":true}' });
  });

  it('rejects duplicate raw secret headers and wrong secrets with the same 401 body', async () => {
    const body = VALID_UPDATE;
    const duplicate = await rawRequest(
      `POST ${TELEGRAM_WEBHOOK_PATH} HTTP/1.1\r\n` +
        `Host: 127.0.0.1\r\n` +
        `${TELEGRAM_WEBHOOK_SECRET_HEADER}: ${SECRET}\r\n` +
        `x-telegram-bot-api-secret-token: ${SECRET}\r\n` +
        `Content-Type: application/json\r\n` +
        `Content-Length: ${Buffer.byteLength(body)}\r\n` +
        `Connection: close\r\n\r\n${body}`,
    );
    expect(duplicate.startsWith('HTTP/1.1 401')).toBe(true);
    const expectedBody = JSON.stringify({
      error: { code: 'TELEGRAM_WEBHOOK_UNAUTHORIZED', message: 'Unauthorized.' },
    });
    expect(responseBody(duplicate)).toBe(expectedBody);

    const wrong = await postBuffer(Buffer.from('{"bad":RAW-MARKER'), {
      [TELEGRAM_WEBHOOK_SECRET_HEADER]: 'wrong-secret',
      'Content-Type': 'application/json',
      'Content-Length': '17',
    });
    expect(wrong).toEqual({ status: 401, body: expectedBody });
    expect(JSON.stringify(wrong)).not.toContain('RAW-MARKER');
  });

  it('rejects unsupported media type and encoding over HTTP with 415', async () => {
    for (const headers of [
      {
        [TELEGRAM_WEBHOOK_SECRET_HEADER]: SECRET,
        'Content-Type': 'text/plain',
        'Content-Length': String(Buffer.byteLength(VALID_UPDATE)),
      },
      {
        [TELEGRAM_WEBHOOK_SECRET_HEADER]: SECRET,
        'Content-Type': 'application/json',
        'Content-Encoding': 'gzip',
        'Content-Length': String(Buffer.byteLength(VALID_UPDATE)),
      },
    ]) {
      const response = await postBuffer(Buffer.from(VALID_UPDATE), headers);
      expect(response).toEqual({
        status: 415,
        body: JSON.stringify({
          error: {
            code: 'TELEGRAM_UNSUPPORTED_MEDIA_TYPE',
            message: 'Unsupported media type.',
          },
        }),
      });
    }
  });
});
