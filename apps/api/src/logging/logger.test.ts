import { Writable } from 'node:stream';

import type { DestinationStream } from 'pino';
import { describe, expect, it } from 'vitest';

import { validateConfig } from '../config/env.js';
import { createAppLogger, createPinoLogger } from './logger.js';
import { REDACTED, REDACTION_FAILED } from './redaction.js';

function capture(): { lines: string[]; stream: DestinationStream } {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(String(chunk));
      callback();
    },
  });
  return { lines, stream: stream as unknown as DestinationStream };
}

function loggerWith(logLevel: string): { lines: string[]; log: ReturnType<typeof createAppLogger> } {
  const config = validateConfig({
    NODE_ENV: 'development',
    PORT: '4000',
    API_BASE_URL: 'http://localhost:4000',
    WEB_BASE_URL: 'http://localhost:3000',
    CORS_ORIGINS: 'http://localhost:3000',
    DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
    LOG_LEVEL: logLevel,
  });
  const { lines, stream } = capture();
  return { lines, log: createAppLogger(config, stream) };
}

function parse(line: string | undefined): Record<string, unknown> {
  return JSON.parse(line ?? '{}') as Record<string, unknown>;
}

describe('structured logging', () => {
  it('writes one JSON object per line with the documented fields', () => {
    const { lines, log } = loggerWith('info');

    log.log('Request completed', {
      requestId: 'req_1',
      route: '/api/v1/search',
      status: 200,
      latencyMs: 12,
    });

    const entry = parse(lines[0]);
    expect(entry['level']).toBe('info');
    expect(entry['msg']).toBe('Request completed');
    expect(entry['requestId']).toBe('req_1');
    expect(entry['route']).toBe('/api/v1/search');
    expect(entry['status']).toBe(200);
    expect(entry['latencyMs']).toBe(12);
    expect(entry['service']).toBe('xdealer-api');
    expect(entry['env']).toBe('development');
    expect(typeof entry['time']).toBe('string');
    expect(lines[0]?.endsWith('\n')).toBe(true);
  });

  it('turns a Nest context string into a field', () => {
    const { lines, log } = loggerWith('info');

    log.log('bootstrap done', 'NestApplication');

    expect(parse(lines[0])['context']).toBe('NestApplication');
  });

  it('does not log a secret from a field key', () => {
    const { lines, log } = loggerWith('info');

    log.log('login attempt', {
      requestId: 'req_1',
      password: 'marker-password-value',
      nested: { refreshToken: 'marker-refresh-value' },
    });

    const raw = lines.join('');
    expect(raw).not.toContain('marker-password-value');
    expect(raw).not.toContain('marker-refresh-value');
    expect(raw).toContain(REDACTED);
  });

  it('does not log a secret from a message string', () => {
    const { lines, log } = loggerWith('info');

    log.log('call failed token=marker-token-value');

    expect(lines.join('')).not.toContain('marker-token-value');
  });

  it('keeps the stack in the server log only', () => {
    const { lines, log } = loggerWith('info');

    log.error('Request failed', { requestId: 'req_1' }, new Error('boom'));

    const entry = parse(lines[0]);
    const err = entry['err'] as Record<string, unknown>;
    expect(entry['level']).toBe('error');
    expect(err['message']).toBe('boom');
    expect(typeof err['stack']).toBe('string');
  });

  it('never serializes initData from nested fields, arrays or mixed-case keys', () => {
    const { lines, log } = loggerWith('info');
    const marker = 'marker-init-data-value';

    log.log('telegram session rejected', {
      requestId: 'req_1',
      method: 'POST',
      route: '/api/v1/telegram/session',
      status: 401,
      code: 'TELEGRAM_INVALID_INIT_DATA',
      latencyMs: 5,
      initData: marker,
      nested: {
        headers: {
          'X-Telegram-Init-Data': marker,
          'Init_Data': marker,
          'tgWebAppData': marker,
        },
        list: [{ INITDATA: marker }, { init_data: marker }],
      },
    });

    const raw = lines.join('');
    expect(raw).not.toContain(marker);
    expect(raw).not.toContain('marker-init');
    expect(raw).toContain(REDACTED);

    const entry = parse(lines[0]);
    expect(entry['requestId']).toBe('req_1');
    expect(entry['method']).toBe('POST');
    expect(entry['route']).toBe('/api/v1/telegram/session');
    expect(entry['status']).toBe(401);
    expect(entry['code']).toBe('TELEGRAM_INVALID_INIT_DATA');
    expect(entry['latencyMs']).toBe(5);
  });

  it('keeps initData out of error paths', () => {
    const { lines, log } = loggerWith('info');
    const marker = 'marker-error-init-data';

    log.error(
      `login failed initData=${marker}`,
      { requestId: 'req_1' },
      new Error(`validation failed for {"initData":"${marker}"}`),
    );

    const raw = lines.join('');
    expect(raw).not.toContain(marker);
    expect(raw).toContain(REDACTED);
    const entry = parse(lines[0]);
    expect(entry['requestId']).toBe('req_1');
    expect(entry['status']).toBeUndefined();
    expect(entry['code']).toBeUndefined();
    expect(entry['msg']).not.toContain(marker);
  });

  it('fails closed when a log payload cannot be redacted', () => {
    const { lines, log } = loggerWith('info');
    const payload: Record<string, unknown> = { requestId: 'req_1' };
    Object.defineProperty(payload, 'body', {
      enumerable: true,
      get() {
        throw new Error('marker-getter-secret');
      },
    });

    expect(() => {
      log.log('request payload', payload);
    }).not.toThrow();

    const raw = lines.join('');
    expect(raw).not.toContain('marker-getter-secret');
    expect(raw).toContain(REDACTION_FAILED);
    const entry = parse(lines[0]);
    expect(entry['params']).toBe(REDACTION_FAILED);
    expect(entry['msg']).toBe('request payload');
  });

  it('withholds the payload when redaction throws unexpectedly', () => {
    const { lines, stream } = capture();
    const config = validateConfig({
      NODE_ENV: 'development',
      PORT: '4000',
      API_BASE_URL: 'http://localhost:4000',
      WEB_BASE_URL: 'http://localhost:3000',
      CORS_ORIGINS: 'http://localhost:3000',
      DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
      LOG_LEVEL: 'info',
    });
    const log = createAppLogger(config, stream);
    const badPayload = new Proxy(
      { initData: 'marker-proxy-secret' },
      {
        ownKeys() {
          throw new Error('enumeration failed');
        },
      },
    );

    expect(() => {
      log.warn('withheld', badPayload);
    }).not.toThrow();

    const raw = lines.join('');
    expect(raw).not.toContain('marker-proxy-secret');
    expect(raw).toContain(REDACTION_FAILED);
    expect(parse(lines[0])['msg']).toBe('withheld');
  });

  it('redacts a sensitive context string', () => {
    const { lines, log } = loggerWith('info');

    log.log('context check', 'initData=marker-context-secret');

    expect(lines.join('')).not.toContain('marker-context-secret');
    expect(parse(lines[0])['context']).toContain(REDACTED);
  });

  it('pino redact paths are a safety net for direct pino writes', () => {
    const config = validateConfig({
      NODE_ENV: 'development',
      PORT: '4000',
      API_BASE_URL: 'http://localhost:4000',
      WEB_BASE_URL: 'http://localhost:3000',
      CORS_ORIGINS: 'http://localhost:3000',
      DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
      LOG_LEVEL: 'info',
    });
    const { lines, stream } = capture();
    const pinoLogger = createPinoLogger(config, stream);

    pinoLogger.info({ initData: 'marker-direct-init', otp: '123456' }, 'direct write');

    const raw = lines.join('');
    expect(raw).not.toContain('marker-direct-init');
    expect(raw).not.toContain('123456');
    expect(raw).toContain(REDACTED);
  });
});

describe('log level control', () => {
  it('drops a line below the configured level', () => {
    const { lines, log } = loggerWith('warn');

    log.log('hidden');
    log.debug('hidden too');
    log.warn('shown');

    expect(lines).toHaveLength(1);
    expect(parse(lines[0])['msg']).toBe('shown');
  });

  it('writes nothing when the level is silent', () => {
    const { lines, log } = loggerWith('silent');

    log.error('hidden');
    log.fatal('hidden');

    expect(lines).toHaveLength(0);
  });

  it('maps verbose to trace', () => {
    const { lines, log } = loggerWith('trace');

    log.verbose('detail');

    expect(parse(lines[0])['level']).toBe('trace');
  });
});
