/**
 * HTTP behaviour of the error, request id, CORS and logging layers.
 *
 * The test starts the real application wiring (`configureApplication`) on an
 * ephemeral port and talks to it with `fetch`. No database, no external
 * service. Readiness must stay 503 because no database client exists yet.
 *
 * Note: vitest compiles with esbuild, which does not emit decorator metadata.
 * A route therefore cannot receive `design:paramtypes`, so the validation test
 * calls the same pipe factory the application registers globally.
 */

import 'reflect-metadata';

import { Writable } from 'node:stream';

import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpException,
  Module,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { IsInt, IsString, Min } from 'class-validator';
import type { INestApplication } from '@nestjs/common';
import type { DestinationStream } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { configureApplication } from './app.factory.js';
import { createValidationPipe } from './common/validation.pipe.js';
import { loadConfig, validateConfig } from './config/env.js';
import { createAppLogger } from './logging/logger.js';

const ENV: Record<string, string> = {
  NODE_ENV: 'development',
  PORT: '4000',
  API_BASE_URL: 'http://localhost:4000',
  WEB_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
};

class LookupDto {
  @IsString()
  name!: string;

  @IsInt()
  @Min(1)
  page!: number;
}

@Controller('probe')
class ProbeController {
  @Get('teapot')
  teapot(): never {
    throw new HttpException('I am a teapot', 418);
  }

  @Get('conflict')
  conflict(): never {
    throw new ConflictException('Offer already exists.');
  }

  @Get('unauthorized')
  unauthorized(): never {
    throw new UnauthorizedException();
  }

  @Get('boom')
  boom(): never {
    throw new Error('database failure password=marker-stack-secret');
  }

  @Post('validated')
  validated(@Body() body: unknown): unknown {
    return createValidationPipe().transform(body, {
      type: 'body',
      metatype: LookupDto,
      data: '',
    });
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

interface RunningApp {
  readonly app: INestApplication;
  readonly base: string;
}

const lines: string[] = [];

function memoryStream(): DestinationStream {
  return new Writable({
    write(chunk, _encoding, callback) {
      lines.push(String(chunk));
      callback();
    },
  }) as unknown as DestinationStream;
}

async function startApp(
  module: unknown,
  config: ReturnType<typeof validateConfig>,
): Promise<RunningApp> {
  const app = await NestFactory.create(module as never, { logger: false });
  configureApplication(app, config, createAppLogger(config, memoryStream()));
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address();
  if (typeof address !== 'object' || address === null) {
    throw new Error('expected a bound TCP address');
  }
  return { app, base: `http://127.0.0.1:${address.port}` };
}

function lastLogFor(requestId: string): Record<string, unknown> | undefined {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index] ?? '';
    if (!line.includes(requestId)) {
      continue;
    }
    try {
      return JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
  }
  return undefined;
}

let real: RunningApp;
let probe: RunningApp;

beforeAll(async () => {
  const config = loadConfig(ENV);
  const probeConfig = validateConfig({ ...ENV, PORT: '4001' });
  real = await startApp((await import('./app.module.js')).AppModule, config);
  probe = await startApp(ProbeModule, probeConfig);
});

afterAll(async () => {
  await real.app.close();
  await probe.app.close();
});

describe('request id', () => {
  it('returns X-Request-ID on a successful response', async () => {
    const response = await fetch(`${real.base}/api/v1/health`);

    expect(response.status).toBe(200);
    expect(response.headers.get('x-request-id')).toMatch(/^req_/);
  });

  it('keeps one id for the whole request', async () => {
    const response = await fetch(`${real.base}/api/v1/health`);
    const header = response.headers.get('x-request-id') ?? '';

    const entry = lastLogFor(header);
    expect(entry?.['requestId']).toBe(header);
  });

  it('creates a different id for each request', async () => {
    const first = await fetch(`${real.base}/api/v1/health`);
    const second = await fetch(`${real.base}/api/v1/health`);

    expect(first.headers.get('x-request-id')).not.toBe(second.headers.get('x-request-id'));
  });

  it('echoes a well-formed client id', async () => {
    const response = await fetch(`${real.base}/api/v1/health`, {
      headers: { 'X-Request-ID': 'client-req-12345678' },
    });

    expect(response.headers.get('x-request-id')).toBe('client-req-12345678');
  });

  it('replaces an unsafe client id', async () => {
    const response = await fetch(`${real.base}/api/v1/health`, {
      headers: { 'X-Request-ID': 'bad id with spaces' },
    });

    expect(response.headers.get('x-request-id')).not.toBe('bad id with spaces');
    expect(response.headers.get('x-request-id')).toMatch(/^req_/);
  });
});

describe('error envelope', () => {
  it('keeps the status of a known HttpException', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/teapot`);
    const body = (await response.json()) as { error: Record<string, unknown> };

    expect(response.status).toBe(418);
    expect(body.error['message']).toBe('I am a teapot');
    expect(body.error['code']).toBe('HTTP_418');
  });

  it('keeps 409 and its message', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/conflict`);
    const body = (await response.json()) as { error: Record<string, unknown> };

    expect(response.status).toBe(409);
    expect(body.error['code']).toBe('HTTP_409');
    expect(body.error['message']).toBe('Offer already exists.');
  });

  it('maps 401 to the documented code', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/unauthorized`);
    const body = (await response.json()) as { error: Record<string, unknown> };

    expect(response.status).toBe(401);
    expect(body.error['code']).toBe('AUTH_INVALID_TOKEN');
  });

  it('maps an unknown route to 404', async () => {
    const response = await fetch(`${real.base}/api/v1/does-not-exist`);
    const body = (await response.json()) as { error: Record<string, unknown> };

    expect(response.status).toBe(404);
    expect(body.error['code']).toBe('RESOURCE_NOT_FOUND');
    expect(body.error['message']).toBe('Cannot GET /api/v1/does-not-exist');
  });

  it.each(['token=marker-token-secret', 'password=marker-password-secret', 'apiKey=marker-api-key-secret'])(
    'drops the query string from a 404 message (%s)',
    async (query) => {
      const response = await fetch(`${real.base}/api/v1/does-not-exist?${query}`);
      const text = await response.text();
      const body = JSON.parse(text) as { error: Record<string, unknown> };

      expect(response.status).toBe(404);
      expect(body.error['code']).toBe('RESOURCE_NOT_FOUND');
      expect(body.error['message']).toBe('Cannot GET /api/v1/does-not-exist');
      expect(text).not.toContain('marker-');
      expect(text).not.toContain('?');
      expect(body.error['requestId']).toBe(response.headers.get('x-request-id'));
      expect(typeof body.error['timestamp']).toBe('string');
    },
  );

  it('returns an envelope with only the documented keys', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/conflict`);
    const body = (await response.json()) as { error: Record<string, unknown> };

    expect(Object.keys(body)).toEqual(['error']);
    expect(Object.keys(body.error).sort()).toEqual([
      'code',
      'message',
      'requestId',
      'timestamp',
    ]);
    expect(body.error['requestId']).toBe(response.headers.get('x-request-id'));
  });

  it('turns an unknown exception into 500 INTERNAL_ERROR', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/boom`);
    const body = (await response.json()) as { error: Record<string, unknown> };

    expect(response.status).toBe(500);
    expect(body.error['code']).toBe('INTERNAL_ERROR');
    expect(body.error['message']).toBe('Internal server error.');
  });

  it('never sends a stack, an internal message or a secret to the client', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/boom`);
    const text = await response.text();

    expect(text).not.toContain('marker-stack-secret');
    expect(text).not.toContain('database failure');
    expect(text).not.toContain('at ');
    expect(text).not.toContain('stack');
  });

  it('logs the 500 with the request id and a redacted stack', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/boom`);
    const requestId = response.headers.get('x-request-id') ?? '';

    const entry = lastLogFor(requestId);
    expect(entry?.['level']).toBe('error');
    expect(entry?.['status']).toBe(500);
    expect(entry?.['code']).toBe('INTERNAL_ERROR');

    const raw = lines.join('');
    expect(raw).toContain('[REDACTED]');
    expect(raw).not.toContain('marker-stack-secret');
  });

  it('returns validation errors in the same envelope', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/validated`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 5, page: 'many', extra: 'marker-submitted-value' }),
    });
    const body = (await response.json()) as {
      error: { code: string; details?: { field: string; issue: string }[] };
    };

    expect(response.status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.details).toEqual(
      expect.arrayContaining([
        { field: 'name', issue: 'isString' },
        { field: 'page', issue: 'isInt' },
        { field: 'extra', issue: 'whitelistValidation' },
      ]),
    );
    expect(JSON.stringify(body)).not.toContain('marker-submitted-value');
  });

  it('accepts a valid body', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/validated`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'oil', page: 2 }),
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ name: 'oil', page: 2 });
  });
});

describe('health endpoints', () => {
  it('keeps readiness at 503 with its fixed body', async () => {
    const response = await fetch(`${real.base}/health/ready`);
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(503);
    expect(body).toEqual({
      status: 'not_ready',
      dependencies: { database: 'not_configured', storage: 'not_configured' },
    });
    expect(response.headers.get('x-request-id')).toMatch(/^req_/);
  });

  it('writes exactly one warn line for a readiness request', async () => {
    const response = await fetch(`${real.base}/health/ready?password=marker-ready-secret`);
    const requestId = response.headers.get('x-request-id') ?? '';

    const matches = lines.filter((line) => line.includes(requestId));
    expect(matches).toHaveLength(1);

    const entry = JSON.parse(matches[0] ?? '{}') as Record<string, unknown>;
    expect(entry['level']).toBe('warn');
    expect(entry['requestId']).toBe(requestId);
    expect(entry['method']).toBe('GET');
    expect(entry['route']).toBe('/health/ready');
    expect(entry['status']).toBe(503);
    expect(typeof entry['latencyMs']).toBe('number');

    const raw = lines.join('');
    expect(raw).not.toContain('marker-ready-secret');
  });
});

describe('CORS', () => {
  it('allows an allowlisted origin', async () => {
    const response = await fetch(`${real.base}/api/v1/health`, {
      headers: { Origin: 'http://localhost:3000' },
    });

    expect(response.headers.get('access-control-allow-origin')).toBe('http://localhost:3000');
    expect(response.headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('answers a preflight with 204 for an allowlisted origin', async () => {
    const response = await fetch(`${real.base}/api/v1/health`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:3000',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'x-request-id',
      },
    });

    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe('http://localhost:3000');
    expect(response.headers.get('access-control-expose-headers')).toContain('X-Request-ID');
  });

  it('rejects an origin that is not allowlisted', async () => {
    const response = await fetch(`${real.base}/api/v1/health`, {
      headers: { Origin: 'http://evil.example' },
    });

    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('security headers', () => {
  it('sets the baseline headers and hides the server banner', async () => {
    const response = await fetch(`${real.base}/api/v1/health`);

    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(response.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(response.headers.get('strict-transport-security')).toBeNull();
    expect(response.headers.get('x-powered-by')).toBeNull();
  });

  it('does not break readiness', async () => {
    const response = await fetch(`${real.base}/health/ready`);

    expect(response.status).toBe(503);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });
});

describe('access log', () => {
  it('logs one line with method, route, status and no query string', async () => {
    const response = await fetch(`${real.base}/api/v1/health?password=marker-query-secret`);
    const requestId = response.headers.get('x-request-id') ?? '';

    const entry = lastLogFor(requestId);
    expect(entry?.['level']).toBe('info');
    expect(entry?.['msg']).toBe('Request completed');
    expect(entry?.['method']).toBe('GET');
    expect(entry?.['route']).toBe('/api/v1/health');
    expect(entry?.['status']).toBe(200);
    expect(typeof entry?.['latencyMs']).toBe('number');
    expect(lines.join('')).not.toContain('marker-query-secret');
  });
});
