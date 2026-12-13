import { Writable } from 'node:stream';

import type { DestinationStream } from 'pino';
import { describe, expect, it } from 'vitest';

import { validateConfig } from '../config/env.js';
import { createAppLogger } from './logger.js';
import { REDACTED } from './redaction.js';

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
