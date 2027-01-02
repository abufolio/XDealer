/**
 * HTTP regression tests for ODR-ADMIN-08 administrative rate limiting.
 *
 * Real wiring: both admin controllers, AdminRateLimitGuard, AuthGuard,
 * PermissionsGuard, validation pipe and the global error filter. Services,
 * persistence, token verification and the authorization decision are
 * deterministic doubles. No database is used.
 */

import 'reflect-metadata';

import { Writable } from 'node:stream';

import { Module } from '@nestjs/common';
import { APP_GUARD, NestFactory, Reflector } from '@nestjs/core';

import type { INestApplication } from '@nestjs/common';
import type { DestinationStream } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { configureApplication } from '../app.factory.js';
import {
  ACCESS_TOKEN_VERIFIER,
  type AccessTokenVerifier,
  type VerifiedAccessTokenClaims,
} from '../auth/access-token-verifier.js';
import { AuthGuard } from '../auth/auth.guard.js';
import { AuthRepository } from '../auth/auth.repository.js';
import { PermissionsGuard } from '../auth/permissions.guard.js';
import { CLOCK } from '../common/clock.js';
import { AUTHORIZATION_PROVIDER } from '../common/authorization.js';
import { loadConfig } from '../config/env.js';
import { createAppLogger } from '../logging/logger.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AdminCompaniesReadController } from './admin-companies-read.controller.js';
import { AdminCompaniesReadService } from './admin-companies-read.service.js';
import { AdminRateLimitGuard } from './admin-rate-limit.guard.js';
import {
  ADMIN_RATE_LIMITER,
  InMemoryAdminRateLimiter,
} from './admin-rate-limiter.js';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';

const NOW = new Date('2026-12-31T12:00:00.000Z');
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const SESSION_A = '33333333-3333-4333-8333-333333333331';
const SESSION_B = '33333333-3333-4333-8333-333333333332';
const COMPANY_ID = '44444444-4444-4444-8444-444444444444';
const TOKEN_A = 'admin-token-a';
const TOKEN_B = 'admin-token-b';

const ENV: Record<string, string> = {
  NODE_ENV: 'development',
  PORT: '4000',
  API_BASE_URL: 'http://localhost:4000',
  WEB_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
};

interface TestUser {
  readonly id: string;
  readonly token: string;
  readonly sessionId: string;
  permissions: Set<string>;
}

const users: Record<string, TestUser> = {
  [TOKEN_A]: {
    id: USER_A,
    token: TOKEN_A,
    sessionId: SESSION_A,
    permissions: new Set(['dealer:read', 'dealer:moderate']),
  },
  [TOKEN_B]: {
    id: USER_B,
    token: TOKEN_B,
    sessionId: SESSION_B,
    permissions: new Set(['dealer:read', 'dealer:moderate']),
  },
};

const fakeVerifier: AccessTokenVerifier = {
  verify: vi.fn(async (token: string): Promise<VerifiedAccessTokenClaims | null> => {
    const user = users[token];
    if (user === undefined) {
      return null;
    }
    return {
      sub: user.id,
      sid: user.sessionId,
      iat: NOW_SECONDS - 60,
      exp: NOW_SECONDS + 300,
      iss: 'xdealer-api',
      aud: 'xdealer-api',
      client_id: 'xdealer-web',
      jti: '55555555-5555-4555-8555-555555555555',
    };
  }),
};

const fakePrisma = {
  userSession: {
    findFirst: vi.fn(async (args: { where?: { id?: string; userId?: string } }) => {
      const user = Object.values(users).find(
        (candidate) =>
          candidate.sessionId === args.where?.id && candidate.id === args.where?.userId,
      );
      if (user === undefined) {
        return null;
      }
      return {
        id: user.sessionId,
        userId: user.id,
        revokedAt: null,
        expiresAt: new Date(NOW.getTime() + 86_400_000),
        user: { id: user.id, status: 'active', deletedAt: null },
      };
    }),
  },
};

const authorization = {
  authorize: vi.fn(async (request: { actorUserId: string; permission: string; companyId: string | null }) => {
    if (request.companyId !== null) {
      return { allowed: false };
    }
    const user = Object.values(users).find((candidate) => candidate.id === request.actorUserId);
    return { allowed: user?.permissions.has(request.permission) === true };
  }),
};

const fakeAdminService = {
  approveCompany: vi.fn(async (_actor: string, companyId: string) => ({
    id: companyId,
    status: 'verified',
  })),
  rejectCompany: vi.fn(async (_actor: string, companyId: string) => ({
    id: companyId,
    status: 'rejected',
  })),
  suspendCompany: vi.fn(async (_actor: string, companyId: string) => ({
    id: companyId,
    status: 'suspended',
  })),
  restoreCompany: vi.fn(async (_actor: string, companyId: string) => ({
    id: companyId,
    status: 'verified',
  })),
  reconsiderCompany: vi.fn(async (_actor: string, companyId: string) => ({
    id: companyId,
    status: 'pending',
  })),
};

const fakeReadService = {
  listDealerCompanies: vi.fn(async () => ({
    data: [],
    meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
  })),
  getDealerCompany: vi.fn(async () => ({
    data: {
      id: COMPANY_ID,
      name: 'Dealer Co',
      type: 'dealer',
      status: 'pending',
      regionId: null,
      logoUrl: null,
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
      maskedPhone: null,
      maskedStir: null,
    },
  })),
};

let currentNow = NOW;
let activeLimiter = new InMemoryAdminRateLimiter(() => currentNow);

@Module({
  controllers: [AdminController, AdminCompaniesReadController],
  providers: [
    { provide: PrismaService, useValue: fakePrisma },
    { provide: CLOCK, useValue: () => currentNow },
    { provide: ACCESS_TOKEN_VERIFIER, useValue: fakeVerifier },
    { provide: Reflector, useValue: new Reflector() },
    AuthRepository,
    AuthGuard,
    { provide: APP_GUARD, useExisting: AuthGuard },
    PermissionsGuard,
    { provide: APP_GUARD, useExisting: PermissionsGuard },
    { provide: AUTHORIZATION_PROVIDER, useValue: authorization },
    {
      provide: ADMIN_RATE_LIMITER,
      useValue: {
        consume: (userId: string): void => activeLimiter.consume(userId),
      },
    },
    AdminRateLimitGuard,
    { provide: AdminService, useValue: fakeAdminService },
    { provide: AdminCompaniesReadService, useValue: fakeReadService },
  ],
})
class AdminRateLimitHttpTestModule {}

interface ApiResponse {
  readonly status: number;
  readonly body: Record<string, unknown>;
  readonly text: string;
  readonly retryAfter: string | null;
}

let app: INestApplication;
let base = '';

function memoryStream(): DestinationStream {
  return new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  }) as unknown as DestinationStream;
}

async function request(
  method: 'GET' | 'POST',
  path: string,
  options: { readonly token?: string; readonly headers?: Record<string, string> } = {},
): Promise<ApiResponse> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.token !== undefined) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  if (method === 'POST') {
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(`${base}/api/v1${path}`, {
    method,
    headers,
    ...(method === 'POST' ? { body: '{}' } : {}),
  });
  const text = await response.text();
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    body = { raw: text };
  }
  return {
    status: response.status,
    body,
    text,
    retryAfter: response.headers.get('retry-after'),
  };
}

function errorCode(body: Record<string, unknown>): string | undefined {
  const error = body['error'];
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const code = (error as Record<string, unknown>)['code'];
  return typeof code === 'string' ? code : undefined;
}

beforeAll(async () => {
  app = await NestFactory.create(AdminRateLimitHttpTestModule, { logger: false });
  const config = loadConfig(ENV);
  configureApplication(app, config, createAppLogger(config, memoryStream()));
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
  currentNow = NOW;
  activeLimiter = new InMemoryAdminRateLimiter(() => currentNow);
  users[TOKEN_A]!.permissions = new Set(['dealer:read', 'dealer:moderate']);
  users[TOKEN_B]!.permissions = new Set(['dealer:read', 'dealer:moderate']);
});

describe('ODR-ADMIN-08 admin rate limiting HTTP', () => {
  it(
    'allows 300 requests, returns 429 RATE_LIMITED with Retry-After on the 301st and recovers after the window',
    async () => {
      for (let index = 0; index < 300; index += 1) {
        const method = index % 2 === 0 ? 'GET' : 'POST';
        const path =
          method === 'GET'
            ? '/admin/companies'
            : `/admin/companies/${COMPANY_ID}/approve`;
        const response = await request(method, path, { token: TOKEN_A });
        expect(response.status).toBe(method === 'GET' ? 200 : 201);
      }
      expect(fakeReadService.listDealerCompanies).toHaveBeenCalledTimes(150);
      expect(fakeAdminService.approveCompany).toHaveBeenCalledTimes(150);

      const limited = await request('GET', '/admin/companies', { token: TOKEN_A });
      expect(limited.status).toBe(429);
      expect(errorCode(limited.body)).toBe('RATE_LIMITED');
      expect(limited.body).toMatchObject({
        error: {
          code: 'RATE_LIMITED',
          requestId: expect.any(String),
        },
      });
      expect(limited.retryAfter).toBe('60');
      expect(limited.text).not.toContain(USER_A);
      expect(fakeReadService.listDealerCompanies).toHaveBeenCalledTimes(150);

      // A rejected moderation request never reaches the protected mutation.
      const limitedMutation = await request(
        'POST',
        `/admin/companies/${COMPANY_ID}/approve`,
        { token: TOKEN_A },
      );
      expect(limitedMutation.status).toBe(429);
      expect(limitedMutation.retryAfter).toBe('60');
      expect(fakeAdminService.approveCompany).toHaveBeenCalledTimes(150);

      currentNow = new Date(NOW.getTime() + 60_000);
      const recovered = await request('GET', '/admin/companies', { token: TOKEN_A });
      expect(recovered.status).toBe(200);
      expect(fakeReadService.listDealerCompanies).toHaveBeenCalledTimes(151);
    },
    60_000,
  );

  it(
    'shares one budget across read and moderation routes and isolates independent admin users',
    async () => {
      for (let index = 0; index < 300; index += 1) {
        const response = await request(
          'POST',
          `/admin/companies/${COMPANY_ID}/approve`,
          { token: TOKEN_A },
        );
        expect(response.status).toBe(201);
      }
      expect((await request('GET', '/admin/companies', { token: TOKEN_A })).status).toBe(429);
      // Client-supplied identity headers are ignored.
      expect(
        (
          await request('GET', '/admin/companies', {
            token: TOKEN_A,
            headers: { 'X-User-Id': USER_B, 'X-Company-Id': COMPANY_ID },
          })
        ).status,
      ).toBe(429);

      // User B still has a full independent budget.
      const other = await request('GET', '/admin/companies', {
        token: TOKEN_B,
        headers: { 'X-User-Id': USER_A },
      });
      expect(other.status).toBe(200);
    },
    60_000,
  );

  it('does not consume budget for unauthenticated or unauthorized requests', async () => {
    const unauthorized = await request('GET', '/admin/companies');
    expect(unauthorized.status).toBe(401);
    expect(errorCode(unauthorized.body)).toBe('AUTH_INVALID_TOKEN');

    users[TOKEN_A]!.permissions = new Set();
    for (let index = 0; index < 5; index += 1) {
      expect((await request('GET', '/admin/companies', { token: TOKEN_A })).status).toBe(403);
    }
    expect(
      (await request('POST', `/admin/companies/${COMPANY_ID}/approve`, { token: TOKEN_A }))
        .status,
    ).toBe(403);
    expect(fakeAdminService.approveCompany).not.toHaveBeenCalled();
    expect(fakeReadService.listDealerCompanies).not.toHaveBeenCalled();

    users[TOKEN_A]!.permissions = new Set(['dealer:read', 'dealer:moderate']);
    expect((await request('GET', '/admin/companies', { token: TOKEN_A })).status).toBe(200);
    expect((await request('GET', '/admin/companies', { token: TOKEN_A })).status).toBe(200);
  });

  it('keeps read and moderation permissions independent under rate limiting', async () => {
    users[TOKEN_A]!.permissions = new Set(['dealer:read']);
    expect((await request('GET', '/admin/companies', { token: TOKEN_A })).status).toBe(200);
    const denied = await request(
      'POST',
      `/admin/companies/${COMPANY_ID}/approve`,
      { token: TOKEN_A },
    );
    expect(denied.status).toBe(403);
    expect(errorCode(denied.body)).toBe('AUTH_FORBIDDEN');
    expect(fakeAdminService.approveCompany).not.toHaveBeenCalled();

    users[TOKEN_A]!.permissions = new Set(['dealer:moderate']);
    expect(
      (await request('POST', `/admin/companies/${COMPANY_ID}/approve`, { token: TOKEN_A })).status,
    ).toBe(201);
    expect((await request('GET', '/admin/companies', { token: TOKEN_A })).status).toBe(403);
  });
});
