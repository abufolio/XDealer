import 'reflect-metadata';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { configureApplication } from '../app.factory.js';
import { loadConfig } from '../config/env.js';
import { createAppLogger } from '../logging/logger.js';
import type { DestinationStream } from 'pino';
import { Writable } from 'node:stream';
import { TelegramAuthService } from './telegram-auth.service.js';
import { AuthController } from './auth.controller.js';
import { SessionService } from './session.service.js';

const ENV: Record<string, string> = {
  NODE_ENV: 'development',
  PORT: '4000',
  API_BASE_URL: 'http://localhost:4000',
  WEB_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
};

const CHALLENGE_ID = '11111111-1111-4111-8111-111111111111';

const fakeTelegram = {
  createChallenge: vi.fn(async () => ({
    challengeId: CHALLENGE_ID,
    expiresIn: 300,
    botDeepLink: 'https://t.me/bot?start=auth_' + CHALLENGE_ID,
  })),
  getStatus: vi.fn(async () => ({ status: 'pending', expiresIn: 299 })),
  complete: vi.fn(async () => ({
    accessToken: 'access',
    refreshToken: 'refresh',
    tokenType: 'Bearer' as const,
    expiresIn: 900,
  })),
};

@Module({
  controllers: [AuthController],
  providers: [
    { provide: TelegramAuthService, useValue: fakeTelegram },
    { provide: SessionService, useValue: {} },
  ],
})
class TelegramChallengeIntegrationModule {}

let app: INestApplication;
let base = '';

function memoryStream(): DestinationStream {
  return new Writable({
    write(chunk, _encoding, callback) {
      callback();
    },
  }) as unknown as DestinationStream;
}

async function api(path: string, options: { method?: string; headers?: Record<string, string>; body?: unknown } = {}) {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(`${base}/api/v1${path}`, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const text = await response.text();
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    body = {};
  }
  return { status: response.status, body, text, headers: response.headers };
}

beforeAll(async () => {
  app = await NestFactory.create(TelegramChallengeIntegrationModule, { logger: false });
  app.setGlobalPrefix('api/v1');
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address();
  if (typeof address !== 'object' || address === null) {
    throw new Error('expected a bound TCP address');
  }
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Telegram challenge HTTP integration', () => {
  it('creates a challenge and sets the binding cookie', async () => {
    const response = await api('/auth/telegram/challenges', {
      method: 'POST',
      body: { phone: '+998901234567' },
    });
    expect(response.status).toBe(200);
    expect((response.body.data as Record<string, unknown>).challengeId).toBe(CHALLENGE_ID);
    expect(response.headers.get('set-cookie')).toContain('tg_auth_binding');
  });

  it('polls challenge status with the binding cookie', async () => {
    const create = await api('/auth/telegram/challenges', {
      method: 'POST',
      body: { phone: '+998901234567' },
    });
    const cookie = create.headers.get('set-cookie')?.split(';')[0] ?? '';
    const response = await api(`/auth/telegram/challenges/${CHALLENGE_ID}/status`, {
      headers: { Cookie: cookie },
    });
    expect(response.status).toBe(200);
    expect((response.body.data as Record<string, unknown>).status).toBe('pending');
  });

  it('completes a challenge with the binding cookie', async () => {
    const create = await api('/auth/telegram/challenges', {
      method: 'POST',
      body: { phone: '+998901234567' },
    });
    const cookie = create.headers.get('set-cookie')?.split(';')[0] ?? '';
    const response = await api('/auth/telegram/complete', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { challengeId: CHALLENGE_ID, fullName: 'Test User' },
    });
    expect(response.status).toBe(200);
    expect((response.body.data as Record<string, unknown>).accessToken).toBe('access');
  });

  it('clears the binding cookie after successful completion', async () => {
    const create = await api('/auth/telegram/challenges', {
      method: 'POST',
      body: { phone: '+998901234567' },
    });
    const cookie = create.headers.get('set-cookie')?.split(';')[0] ?? '';
    const response = await api('/auth/telegram/complete', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { challengeId: CHALLENGE_ID },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toContain('tg_auth_binding');
  });

  it('does not clear the binding cookie after unsuccessful completion', async () => {
    fakeTelegram.complete.mockRejectedValueOnce(new Error('completion failed'));
    const create = await api('/auth/telegram/challenges', {
      method: 'POST',
      body: { phone: '+998901234567' },
    });
    const cookie = create.headers.get('set-cookie')?.split(';')[0] ?? '';
    const response = await api('/auth/telegram/complete', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { challengeId: CHALLENGE_ID },
    });
    expect(response.status).not.toBe(200);
    expect(response.headers.get('set-cookie')).toBeNull();
  });
});