/**
 * HTTP behaviour of the error, request id, CORS and logging layers.
 *
 * The test starts the real application wiring (`configureApplication`) on an
 * ephemeral port and talks to it with `fetch`. No database, no external
 * service. The Prisma readiness query is mocked: it rejects by default so the
 * readiness route stays 503 without opening a connection.
 *
 * Note: vitest compiles with esbuild, which does not emit decorator metadata.
 * A route therefore cannot receive `design:paramtypes`, so the validation test
 * calls the same pipe factory the application registers globally.
 */

import 'reflect-metadata';

import { Writable } from 'node:stream';

import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpException,
  Module,
  NotFoundException,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Type } from 'class-transformer';
import { IsArray, IsInt, IsOptional, IsString, Min, ValidateNested } from 'class-validator';
import type { INestApplication } from '@nestjs/common';
import type { DestinationStream } from 'pino';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';

import { configureApplication } from './app.factory.js';
import { RateLimitedException } from './common/rate-limit.exception.js';
import { createValidationPipe } from './common/validation.pipe.js';
import { loadConfig, validateConfig } from './config/env.js';
import { createAppLogger } from './logging/logger.js';
import { PrismaService } from './prisma/prisma.service.js';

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

/**
 * Fixtures for ODR-E08. No production DTO has a nested property yet (the API
 * exposes the health module only), so the nested rule is proven with these
 * test-only DTOs through the real global pipe and HTTP wiring.
 */
class NestedAddressDto {
  @IsString()
  city!: string;
}

class NestedDealerDto {
  @ValidateNested()
  @Type(() => NestedAddressDto)
  address!: NestedAddressDto;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => NestedAddressDto)
  branches?: NestedAddressDto[];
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

  @Get('forbidden')
  forbidden(): never {
    throw new ForbiddenException();
  }

  @Get('rate-limited')
  rateLimited(): never {
    throw new RateLimitedException(7);
  }

  @Get('dependency-unavailable')
  dependencyUnavailable(): never {
    // An explicit code passes through the filter unchanged. The 5xx message is
    // generic, so the thrown text must never reach the client.
    throw new HttpException(
      { code: 'DEPENDENCY_UNAVAILABLE', message: 'Database connection failed.' },
      503,
    );
  }

  @Get('bad-request')
  badRequest(): never {
    throw new BadRequestException('Reset failed for token=marker-leak-secret');
  }

  @Get('conflict-code')
  conflictCode(): never {
    throw new HttpException(
      { code: 'OFFER_DUPLICATE', message: 'Duplicate offer marker-conflict-secret' },
      409,
    );
  }

  @Get('conflict-placeholder-code')
  conflictPlaceholderCode(): never {
    // `HTTP_409` is not a contract value: the filter falls back to `CONFLICT`.
    throw new HttpException({ code: 'HTTP_409', message: 'placeholder text' }, 409);
  }

  @Get('unknown-code')
  unknownCode(): never {
    throw new HttpException({ code: 'SOMETHING_CUSTOM', message: 'custom text' }, 409);
  }

  @Get('missing')
  missing(): never {
    throw new NotFoundException('Dealer 42 not found marker-idor-secret');
  }

  @Get('unprocessable')
  unprocessable(): never {
    throw new HttpException('Promotion rule failed marker-rule-secret', 422);
  }

  @Get('unprocessable-code')
  unprocessableCode(): never {
    throw new HttpException(
      { code: 'PROMOTION_PRICE_NOT_LOWER', message: 'not lower marker-promo-secret' },
      422,
    );
  }

  @Get('unavailable-plain')
  unavailablePlain(): never {
    throw new HttpException('Database connection failed marker-db-secret', 503);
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

  @Post('nested')
  nested(@Body() body: unknown): unknown {
    return createValidationPipe().transform(body, {
      type: 'body',
      metatype: NestedDealerDto,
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

type QueryRaw = (...args: unknown[]) => Promise<unknown>;

let real: RunningApp;
let probe: RunningApp;
let queryRaw: MockInstance<QueryRaw>;

beforeAll(async () => {
  const config = loadConfig(ENV);
  const probeConfig = validateConfig({ ...ENV, PORT: '4001' });
  queryRaw = vi.spyOn(
    PrismaService.prototype as unknown as { $queryRaw: QueryRaw },
    '$queryRaw',
  );
  queryRaw.mockRejectedValue(new Error('database unavailable'));
  real = await startApp((await import('./app.module.js')).AppModule.register(), config);
  probe = await startApp(ProbeModule, probeConfig);
});

afterAll(async () => {
  await real.app.close();
  await probe.app.close();
  queryRaw.mockRestore();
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
  it('does not echo the thrown text for a status without a canonical code', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/teapot`);
    const text = await response.text();
    const body = JSON.parse(text) as { error: Record<string, unknown> };

    expect(response.status).toBe(418);
    expect(body.error['code']).toBe('HTTP_418');
    expect(body.error['message']).toBe('The request failed.');
    expect(text).not.toContain('I am a teapot');
  });

  it('maps 409 to CONFLICT with catalog text', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/conflict`);
    const text = await response.text();
    const body = JSON.parse(text) as { error: Record<string, unknown> };

    expect(response.status).toBe(409);
    expect(body.error['code']).toBe('CONFLICT');
    expect(body.error['message']).toBe('The request conflicts with the current state.');
    expect(text).not.toContain('Offer already exists.');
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
    expect(body.error['message']).toBe('Resource not found.');
    expect(JSON.stringify(body)).not.toContain('Cannot GET');
  });

  it.each(['token=marker-token-secret', 'password=marker-password-secret', 'apiKey=marker-api-key-secret'])(
    'drops the query string from a 404 message (%s)',
    async (query) => {
      const response = await fetch(`${real.base}/api/v1/does-not-exist?${query}`);
      const text = await response.text();
      const body = JSON.parse(text) as { error: Record<string, unknown> };

      expect(response.status).toBe(404);
      expect(body.error['code']).toBe('RESOURCE_NOT_FOUND');
      expect(body.error['message']).toBe('Resource not found.');
      expect(text).not.toContain('Cannot GET');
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

describe('error contract: 403, 429 and 503', () => {
  it('answers a forbidden request with 403 AUTH_FORBIDDEN', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/forbidden`);
    const body = (await response.json()) as { error: Record<string, unknown> };

    expect(response.status).toBe(403);
    expect(Object.keys(body)).toEqual(['error']);
    expect(Object.keys(body.error).sort()).toEqual([
      'code',
      'message',
      'requestId',
      'timestamp',
    ]);
    expect(body.error['code']).toBe('AUTH_FORBIDDEN');
    expect(typeof body.error['message']).toBe('string');
    expect(body.error['requestId']).toBe(response.headers.get('x-request-id'));
    expect(typeof body.error['timestamp']).toBe('string');
  });

  it('answers a rate limited request with 429 RATE_LIMITED', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/rate-limited`);
    const body = (await response.json()) as { error: Record<string, unknown> };

    expect(response.status).toBe(429);
    expect(Object.keys(body)).toEqual(['error']);
    expect(Object.keys(body.error).sort()).toEqual([
      'code',
      'message',
      'requestId',
      'timestamp',
    ]);
    expect(body.error['code']).toBe('RATE_LIMITED');
    expect(response.headers.get('retry-after')).toBe('7');
    expect(typeof body.error['message']).toBe('string');
    expect(body.error['requestId']).toBe(response.headers.get('x-request-id'));
    expect(typeof body.error['timestamp']).toBe('string');
  });

  it('answers an unavailable dependency with 503 DEPENDENCY_UNAVAILABLE', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/dependency-unavailable`);
    const text = await response.text();
    const body = JSON.parse(text) as { error: Record<string, unknown> };

    expect(response.status).toBe(503);
    expect(Object.keys(body)).toEqual(['error']);
    expect(Object.keys(body.error).sort()).toEqual([
      'code',
      'message',
      'requestId',
      'timestamp',
    ]);
    expect(body.error['code']).toBe('DEPENDENCY_UNAVAILABLE');
    expect(typeof body.error['requestId']).toBe('string');
    expect(body.error['requestId']).toBe(response.headers.get('x-request-id'));
    expect(typeof body.error['timestamp']).toBe('string');
    expect(text).not.toContain('Database connection failed.');
  });

  it('keeps the readiness 503 body separate from the error envelope', async () => {
    const response = await fetch(`${real.base}/health/ready`);
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(503);
    expect(Object.keys(body).sort()).toEqual(['dependencies', 'status']);
    expect(body).not.toHaveProperty('error');
  });
});

describe('health endpoints', () => {
  it('keeps readiness at 503 when the database is unavailable', async () => {
    const response = await fetch(`${real.base}/health/ready`);
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(503);
    expect(body).toEqual({
      status: 'not_ready',
      dependencies: { database: 'unavailable', storage: 'not_configured' },
    });
    expect(response.headers.get('x-request-id')).toMatch(/^req_/);
  });

  it('returns ready when the database answers the ping', async () => {
    queryRaw.mockResolvedValueOnce([{ ok: 1 }]);
    const response = await fetch(`${real.base}/health/ready`);
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body).toEqual({
      status: 'ready',
      dependencies: { database: 'ok', storage: 'not_configured' },
    });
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

describe('error contract: 400, 404, 409, 422 and 503 (ODR-E01…ODR-E07)', () => {
  it('answers a plain 400 with BAD_REQUEST, not the validation code (ODR-E05)', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/bad-request`);
    const text = await response.text();
    const body = JSON.parse(text) as { error: Record<string, unknown> };

    expect(response.status).toBe(400);
    expect(body.error['code']).toBe('BAD_REQUEST');
    expect(body.error['message']).toBe('Bad request.');
    expect(text).not.toContain('marker-leak-secret');
    expect(text).not.toContain('Reset failed');
    expect(lines.join('')).not.toContain('marker-leak-secret');
  });

  it('keeps the DTO validation code and its field details (ODR-E05)', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/validated`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 5, page: 'many' }),
    });
    const body = (await response.json()) as {
      error: { code: string; message: string; details?: unknown[] };
    };

    expect(response.status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.message).toBe('Request validation failed.');
    expect(body.error.details).toEqual(
      expect.arrayContaining([
        { field: 'name', issue: 'isString' },
        { field: 'page', issue: 'isInt' },
      ]),
    );
  });

  it('keeps a feature-specific 409 code and its catalog text (ODR-E01)', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/conflict-code`);
    const text = await response.text();
    const body = JSON.parse(text) as { error: Record<string, unknown> };

    expect(response.status).toBe(409);
    expect(body.error['code']).toBe('OFFER_DUPLICATE');
    expect(body.error['message']).toBe('This offer already exists.');
    expect(text).not.toContain('marker-conflict-secret');
    expect(body.error['requestId']).toBe(response.headers.get('x-request-id'));
    expect(typeof body.error['timestamp']).toBe('string');
  });

  it('replaces a status placeholder code with CONFLICT (ODR-E01)', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/conflict-placeholder-code`);
    const body = (await response.json()) as { error: Record<string, unknown> };

    expect(response.status).toBe(409);
    expect(body.error['code']).toBe('CONFLICT');
    expect(body.error['message']).toBe('The request conflicts with the current state.');
  });

  it('keeps an unknown feature code and uses safe text (ODR-E03)', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/unknown-code`);
    const text = await response.text();
    const body = JSON.parse(text) as { error: Record<string, unknown> };

    expect(response.status).toBe(409);
    expect(body.error['code']).toBe('SOMETHING_CUSTOM');
    expect(body.error['message']).toBe('The request conflicts with the current state.');
    expect(text).not.toContain('custom text');
  });

  it('answers a 404 from a controller with the canonical message (ODR-E06)', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/missing`);
    const text = await response.text();
    const body = JSON.parse(text) as { error: Record<string, unknown> };

    expect(response.status).toBe(404);
    expect(body.error['code']).toBe('RESOURCE_NOT_FOUND');
    expect(body.error['message']).toBe('Resource not found.');
    expect(text).not.toContain('marker-idor-secret');
    expect(text).not.toContain('Dealer 42');
  });

  it('answers a plain 422 with UNPROCESSABLE_ENTITY (ODR-E02)', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/unprocessable`);
    const text = await response.text();
    const body = JSON.parse(text) as { error: Record<string, unknown> };

    expect(response.status).toBe(422);
    expect(body.error['code']).toBe('UNPROCESSABLE_ENTITY');
    expect(body.error['message']).toBe('The request cannot be processed.');
    expect(text).not.toContain('marker-rule-secret');
  });

  it('keeps a feature-specific 422 code and its catalog text (ODR-E02)', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/unprocessable-code`);
    const text = await response.text();
    const body = JSON.parse(text) as { error: Record<string, unknown> };

    expect(response.status).toBe(422);
    expect(body.error['code']).toBe('PROMOTION_PRICE_NOT_LOWER');
    expect(body.error['message']).toBe('The promotion price must be lower than the offer price.');
    expect(text).not.toContain('marker-promo-secret');
  });

  it('answers a plain 503 with Service unavailable. (ODR-E07)', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/unavailable-plain`);
    const text = await response.text();
    const body = JSON.parse(text) as { error: Record<string, unknown> };

    expect(response.status).toBe(503);
    expect(body.error['code']).toBe('DEPENDENCY_UNAVAILABLE');
    expect(body.error['message']).toBe('Service unavailable.');
    expect(text).not.toContain('marker-db-secret');
    expect(text).not.toContain('Database connection failed');
  });

  it('uses the 503 catalog text for an explicit code too (ODR-E07)', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/dependency-unavailable`);
    const body = (await response.json()) as { error: Record<string, unknown> };

    expect(response.status).toBe(503);
    expect(body.error['code']).toBe('DEPENDENCY_UNAVAILABLE');
    expect(body.error['message']).toBe('Service unavailable.');
  });

  it('reports a nested field path without echoing the value', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/nested`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: { city: 5 } }),
    });
    const text = await response.text();
    const body = JSON.parse(text) as {
      error: { code: string; details?: { field: string; issue: string }[] };
    };

    expect(response.status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.details).toEqual(
      expect.arrayContaining([{ field: 'address.city', issue: 'isString' }]),
    );
    for (const detail of body.error.details ?? []) {
      expect(Object.keys(detail).sort()).toEqual(['field', 'issue']);
    }
    expect(text).not.toContain('must be a string');
  });

  it('accepts a valid nested body', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/nested`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: { city: 'Namangan' } }),
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ address: { city: 'Namangan' } });
  });

  it('rejects an invalid item in a nested array with its index (ODR-E08)', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/nested`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        address: { city: 'Namangan' },
        branches: [{ city: 'Chust' }, { city: 7 }],
      }),
    });
    const text = await response.text();
    const body = JSON.parse(text) as {
      error: { code: string; details?: { field: string; issue: string }[] };
    };

    expect(response.status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.details).toEqual(
      expect.arrayContaining([{ field: 'branches.1.city', issue: 'isString' }]),
    );
    for (const detail of body.error.details ?? []) {
      expect(Object.keys(detail).sort()).toEqual(['field', 'issue']);
    }
    expect(text).not.toContain('must be a string');
  });

  it('accepts a valid nested array', async () => {
    const payload = {
      address: { city: 'Namangan' },
      branches: [{ city: 'Chust' }, { city: 'Pop' }],
    };
    const response = await fetch(`${probe.base}/api/v1/probe/nested`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual(payload);
  });

  it('rejects an unknown nested property in an object and in an array item (ODR-E08)', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/nested`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        address: { city: 'Namangan', zip: 'marker-nested-extra' },
        branches: [{ city: 'Chust', region: 'marker-array-extra' }],
      }),
    });
    const text = await response.text();
    const body = JSON.parse(text) as {
      error: {
        code: string;
        requestId?: string;
        details?: { field: string; issue: string }[];
      };
    };

    expect(response.status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.details).toEqual(
      expect.arrayContaining([
        { field: 'address.zip', issue: 'whitelistValidation' },
        { field: 'branches.0.region', issue: 'whitelistValidation' },
      ]),
    );
    expect(text).not.toContain('marker-nested-extra');
    expect(text).not.toContain('marker-array-extra');
    expect(body.error.requestId).toBe(response.headers.get('x-request-id'));
  });

  it('rejects a non-array value for a nested array property (ODR-E08)', async () => {
    const response = await fetch(`${probe.base}/api/v1/probe/nested`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: { city: 'Namangan' }, branches: { city: 'Chust' } }),
    });
    const body = (await response.json()) as {
      error: { code: string; details?: { field: string; issue: string }[] };
    };

    expect(response.status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.details).toEqual(
      expect.arrayContaining([{ field: 'branches', issue: 'isArray' }]),
    );
  });
});

describe('companies auth boundary', () => {
  const companyId = '00000000-0000-4000-8000-000000000001';

  it('rejects listing companies without auth context', async () => {
    const response = await fetch(`${real.base}/api/v1/companies`);
    const body = (await response.json()) as { error: { code: string; message: string } };

    expect(response.status).toBe(401);
    expect(body.error.code).toBe('AUTH_INVALID_TOKEN');
    expect(body.error.message).toBe('Authentication is required.');
  });

  it('rejects reading a company without auth context', async () => {
    const response = await fetch(`${real.base}/api/v1/companies/${companyId}`);
    const body = (await response.json()) as { error: { code: string } };

    expect(response.status).toBe(401);
    expect(body.error.code).toBe('AUTH_INVALID_TOKEN');
  });

  it('rejects creating a company without auth context', async () => {
    const response = await fetch(`${real.base}/api/v1/companies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'store', name: 'Test company' }),
    });
    const body = (await response.json()) as { error: { code: string } };

    expect(response.status).toBe(401);
    expect(body.error.code).toBe('AUTH_INVALID_TOKEN');
  });

  it('rejects updating a company without auth context', async () => {
    const response = await fetch(`${real.base}/api/v1/companies/${companyId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Updated' }),
    });
    const body = (await response.json()) as { error: { code: string } };

    expect(response.status).toBe(401);
    expect(body.error.code).toBe('AUTH_INVALID_TOKEN');
  });
});

describe('company members auth boundary', () => {
  const companyId = '00000000-0000-4000-8000-000000000001';
  const userId = '00000000-0000-4000-8000-000000000002';

  it('rejects listing members without auth context', async () => {
    const response = await fetch(`${real.base}/api/v1/companies/${companyId}/members`);
    const body = (await response.json()) as { error: { code: string } };
    expect(response.status).toBe(401);
    expect(body.error.code).toBe('AUTH_INVALID_TOKEN');
  });

  it('rejects adding a member without auth context', async () => {
    const response = await fetch(`${real.base}/api/v1/companies/${companyId}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, roleId: '00000000-0000-4000-8000-000000000003' }),
    });
    const body = (await response.json()) as { error: { code: string } };
    expect(response.status).toBe(401);
    expect(body.error.code).toBe('AUTH_INVALID_TOKEN');
  });

  it('rejects revoking a member without auth context', async () => {
    const response = await fetch(`${real.base}/api/v1/companies/${companyId}/members/${userId}`, {
      method: 'DELETE',
    });
    const body = (await response.json()) as { error: { code: string } };
    expect(response.status).toBe(401);
    expect(body.error.code).toBe('AUTH_INVALID_TOKEN');
  });
});
