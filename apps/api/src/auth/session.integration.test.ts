import 'reflect-metadata';

import { Writable } from 'node:stream';

import { Module } from '@nestjs/common';
import { APP_GUARD, NestFactory, Reflector } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import type { DestinationStream } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { configureApplication } from '../app.factory.js';
import { CLOCK } from '../common/clock.js';
import { loadConfig } from '../config/env.js';
import { createAppLogger } from '../logging/logger.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ACCESS_TOKEN_VERIFIER,
  type AccessTokenVerifier,
  type VerifiedAccessTokenClaims,
} from './access-token-verifier.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthRepository } from './auth.repository.js';
import { PermissionsGuard } from './permissions.guard.js';
import { SessionRepository } from './session.repository.js';
import { SessionService } from './session.service.js';

const NOW = new Date('2026-12-21T12:00:00.000Z');
const EARLIER = new Date('2026-12-20T12:00:00.000Z');
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);
const SESSION_FUTURE = new Date(NOW.getTime() + 86_400_000);

const ALICE = '11111111-1111-4111-8111-111111111111';
const BOB = '22222222-2222-4222-8222-222222222222';

const SESSION_A1 = '10000000-0000-4000-8000-000000000001';
const SESSION_A2 = '10000000-0000-4000-8000-000000000002';
const SESSION_B1 = '10000000-0000-4000-8000-000000000003';

const ALICE_TOKEN_ONE = 'alice-access-one';
const ALICE_TOKEN_TWO = 'alice-access-two';
const BOB_TOKEN_ONE = 'bob-access-one';

const ENV: Record<string, string> = {
  NODE_ENV: 'development',
  PORT: '4000',
  API_BASE_URL: 'http://localhost:4000',
  WEB_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
};

interface SessionRow {
  id: string;
  userId: string;
  revokedAt: Date | null;
  expiresAt: Date;
}

interface RefreshTokenRow {
  id: string;
  userId: string;
  sessionId: string;
  tokenHash: string;
  revokedAt: Date | null;
}

let sessions = new Map<string, SessionRow>();
let refreshTokens = new Map<string, RefreshTokenRow>();
let accessTokens = new Map<string, VerifiedAccessTokenClaims>();
let failNextTokenRevalidation = false;

function seedState(): void {
  sessions = new Map([
    [SESSION_A1, { id: SESSION_A1, userId: ALICE, revokedAt: null, expiresAt: SESSION_FUTURE }],
    [SESSION_A2, { id: SESSION_A2, userId: ALICE, revokedAt: null, expiresAt: SESSION_FUTURE }],
    [SESSION_B1, { id: SESSION_B1, userId: BOB, revokedAt: null, expiresAt: SESSION_FUTURE }],
  ]);
  refreshTokens = new Map([
    [
      'refresh-a1-1',
      {
        id: 'refresh-a1-1',
        userId: ALICE,
        sessionId: SESSION_A1,
        tokenHash: 'hash-refresh-a1-1',
        revokedAt: null,
      },
    ],
    [
      'refresh-a1-old',
      {
        id: 'refresh-a1-old',
        userId: ALICE,
        sessionId: SESSION_A1,
        tokenHash: 'hash-refresh-a1-old',
        revokedAt: EARLIER,
      },
    ],
    [
      'refresh-a2-1',
      {
        id: 'refresh-a2-1',
        userId: ALICE,
        sessionId: SESSION_A2,
        tokenHash: 'hash-refresh-a2-1',
        revokedAt: null,
      },
    ],
    [
      'refresh-b1-1',
      {
        id: 'refresh-b1-1',
        userId: BOB,
        sessionId: SESSION_B1,
        tokenHash: 'hash-refresh-b1-1',
        revokedAt: null,
      },
    ],
  ]);
  accessTokens = new Map([
    [
      ALICE_TOKEN_ONE,
      {
        sub: ALICE,
        sid: SESSION_A1,
        iat: NOW_SECONDS - 60,
        exp: NOW_SECONDS + 300,
        iss: 'xdealer-api',
        aud: 'xdealer-api',
        client_id: 'xdealer-web',
        jti: '99999999-9999-4999-8999-999999999999',
      },
    ],
    [
      ALICE_TOKEN_TWO,
      {
        sub: ALICE,
        sid: SESSION_A2,
        iat: NOW_SECONDS - 60,
        exp: NOW_SECONDS + 300,
        iss: 'xdealer-api',
        aud: 'xdealer-api',
        client_id: 'xdealer-web',
        jti: '99999999-9999-4999-8999-999999999999',
      },
    ],
    [
      BOB_TOKEN_ONE,
      {
        sub: BOB,
        sid: SESSION_B1,
        iat: NOW_SECONDS - 60,
        exp: NOW_SECONDS + 300,
        iss: 'xdealer-api',
        aud: 'xdealer-api',
        client_id: 'xdealer-web',
        jti: '99999999-9999-4999-8999-999999999999',
      },
    ],
  ]);
  failNextTokenRevalidation = false;
}

interface Where {
  id?: string;
  userId?: string;
  sessionId?: string;
  revokedAt?: Date | null;
}

interface DelegateArgs {
  where?: Where;
  data?: { revokedAt?: Date };
  select?: Record<string, boolean>;
}

function matches(
  row: { id?: string; userId: string; sessionId?: string; revokedAt: Date | null },
  where: Where = {},
): boolean {
  if (where.id !== undefined && row.id !== where.id) return false;
  if (where.userId !== undefined && row.userId !== where.userId) return false;
  if (where.sessionId !== undefined && row.sessionId !== where.sessionId) return false;
  if (where.revokedAt === null && row.revokedAt !== null) return false;
  if (where.revokedAt instanceof Date && row.revokedAt?.getTime() !== where.revokedAt.getTime()) {
    return false;
  }
  return true;
}

const delegates = {
  userSession: {
    findFirst: async (args: DelegateArgs) => {
      for (const session of sessions.values()) {
        if (!matches(session, args.where)) continue;
        if (args.select?.user !== undefined) {
          return {
            id: session.id,
            userId: session.userId,
            revokedAt: session.revokedAt,
            expiresAt: session.expiresAt,
            user: { id: session.userId, status: 'active', deletedAt: null },
          };
        }
        return args.select?.id === true ? { id: session.id } : { ...session };
      }
      return null;
    },
    updateMany: async (args: DelegateArgs) => {
      let count = 0;
      for (const session of sessions.values()) {
        if (matches(session, args.where)) {
          session.revokedAt = args.data?.revokedAt ?? session.revokedAt;
          count += 1;
        }
      }
      return { count };
    },
  },
  refreshToken: {
    updateMany: async (args: DelegateArgs) => {
      if (failNextTokenRevalidation) {
        failNextTokenRevalidation = false;
        throw new Error('injected token revocation failure');
      }
      let count = 0;
      for (const token of refreshTokens.values()) {
        if (matches(token, args.where)) {
          token.revokedAt = args.data?.revokedAt ?? token.revokedAt;
          count += 1;
        }
      }
      return { count };
    },
  },
};

const fakePrisma = {
  ...delegates,
  $transaction: vi.fn(
    async (operation: (tx: typeof delegates) => Promise<unknown>) => {
      const beforeSessions = new Map(
        [...sessions.values()].map((row) => [row.id, { ...row }]),
      );
      const beforeTokens = new Map(
        [...refreshTokens.values()].map((row) => [row.id, { ...row }]),
      );
      try {
        return await operation(delegates);
      } catch (error) {
        sessions = beforeSessions;
        refreshTokens = beforeTokens;
        throw error;
      }
    },
  ),
};

const verifyToken = vi.fn(async (token: string) => accessTokens.get(token) ?? null);
const fakeVerifier: AccessTokenVerifier = { verify: verifyToken };

@Module({
  controllers: [AuthController],
  providers: [
    { provide: PrismaService, useValue: fakePrisma },
    { provide: CLOCK, useValue: () => NOW },
    { provide: ACCESS_TOKEN_VERIFIER, useValue: fakeVerifier },
    { provide: Reflector, useValue: new Reflector() },
    AuthRepository,
    SessionRepository,
    SessionService,
    AuthGuard,
    { provide: APP_GUARD, useExisting: AuthGuard },
    PermissionsGuard,
    { provide: APP_GUARD, useExisting: PermissionsGuard },
  ],
})
class SessionIntegrationTestModule {}

interface ApiResponse {
  readonly status: number;
  readonly body: Record<string, unknown>;
  readonly text: string;
}

let app: INestApplication;
let base = '';
const logLines: string[] = [];

function memoryStream(): DestinationStream {
  return new Writable({
    write(chunk, _encoding, callback) {
      logLines.push(String(chunk));
      callback();
    },
  }) as unknown as DestinationStream;
}

async function api(
  path: string,
  options: {
    readonly method?: string;
    readonly token?: string;
    readonly headers?: Record<string, string>;
    readonly body?: unknown;
  } = {},
): Promise<ApiResponse> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.token !== undefined) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(`${base}/api/v1${path}`, {
    method: options.method ?? 'POST',
    headers,
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const text = await response.text();
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    body = {};
  }
  return { status: response.status, body, text };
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
  app = await NestFactory.create(SessionIntegrationTestModule, { logger: false });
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
  seedState();
  vi.clearAllMocks();
});

describe('Session HTTP integration (controlled repository/transaction doubles)', () => {
  it('rejects unauthenticated session control requests with 401', async () => {
    const response = await api('/auth/logout');

    expect(response.status).toBe(401);
    expect(errorCode(response.body)).toBe('AUTH_INVALID_TOKEN');
    expect(sessions.get(SESSION_A1)?.revokedAt).toBeNull();
    expect(refreshTokens.get('refresh-a1-1')?.revokedAt).toBeNull();
    expect(fakePrisma.$transaction).not.toHaveBeenCalled();
  });

  it('logs out only the current session and immediately rejects its token', async () => {
    const response = await api('/auth/logout', {
      token: ALICE_TOKEN_ONE,
      headers: { 'X-Session-Id': SESSION_B1, 'X-User-Id': BOB },
      body: { sessionId: SESSION_B1, userId: BOB },
    });

    expect(response.status).toBe(204);
    expect(response.text).toBe('');
    expect(sessions.get(SESSION_A1)?.revokedAt).toEqual(NOW);
    expect(sessions.get(SESSION_A2)?.revokedAt).toBeNull();
    expect(sessions.get(SESSION_B1)?.revokedAt).toBeNull();
    expect(refreshTokens.get('refresh-a1-1')?.revokedAt).toEqual(NOW);
    expect(refreshTokens.get('refresh-a1-old')?.revokedAt).toEqual(EARLIER);
    expect(refreshTokens.get('refresh-a2-1')?.revokedAt).toBeNull();
    expect(refreshTokens.get('refresh-b1-1')?.revokedAt).toBeNull();

    const replay = await api('/auth/logout-all', { token: ALICE_TOKEN_ONE });
    expect(replay.status).toBe(401);
    expect(errorCode(replay.body)).toBe('AUTH_INVALID_TOKEN');
  });

  it('revokes all active sessions for the authenticated user only', async () => {
    const response = await api('/auth/logout-all', { token: ALICE_TOKEN_ONE });

    expect(response.status).toBe(204);
    expect(sessions.get(SESSION_A1)?.revokedAt).toEqual(NOW);
    expect(sessions.get(SESSION_A2)?.revokedAt).toEqual(NOW);
    expect(sessions.get(SESSION_B1)?.revokedAt).toBeNull();
    expect(refreshTokens.get('refresh-a1-1')?.revokedAt).toEqual(NOW);
    expect(refreshTokens.get('refresh-a2-1')?.revokedAt).toEqual(NOW);
    expect(refreshTokens.get('refresh-a1-old')?.revokedAt).toEqual(EARLIER);
    expect(refreshTokens.get('refresh-b1-1')?.revokedAt).toBeNull();

    const firstReplay = await api('/auth/logout', { token: ALICE_TOKEN_ONE });
    expect(firstReplay.status).toBe(401);
    const secondReplay = await api('/auth/logout', { token: ALICE_TOKEN_TWO });
    expect(secondReplay.status).toBe(401);

    // Bob's token remains valid; only ownership prevents touching Alice's rows.
    const foreignTarget = await api(`/auth/sessions/${SESSION_A1}`, {
      method: 'DELETE',
      token: BOB_TOKEN_ONE,
    });
    expect(foreignTarget.status).toBe(404);
    expect(errorCode(foreignTarget.body)).toBe('RESOURCE_NOT_FOUND');
    expect(sessions.get(SESSION_B1)?.revokedAt).toBeNull();
  });

  it('prevents a user from revoking another user session in either direction', async () => {
    const bobRevokesAlice = await api(`/auth/sessions/${SESSION_A1}`, {
      method: 'DELETE',
      token: BOB_TOKEN_ONE,
    });
    expect(bobRevokesAlice.status).toBe(404);
    expect(sessions.get(SESSION_A1)?.revokedAt).toBeNull();
    expect(refreshTokens.get('refresh-a1-1')?.revokedAt).toBeNull();

    const aliceRevokesBob = await api(`/auth/sessions/${SESSION_B1}`, {
      method: 'DELETE',
      token: ALICE_TOKEN_ONE,
    });
    expect(aliceRevokesBob.status).toBe(404);
    expect(sessions.get(SESSION_B1)?.revokedAt).toBeNull();
    expect(refreshTokens.get('refresh-b1-1')?.revokedAt).toBeNull();

    // Both callers still have valid sessions after the denied attempts.
    const bobLogout = await api('/auth/logout', { token: BOB_TOKEN_ONE });
    expect(bobLogout.status).toBe(204);
    const aliceLogout = await api('/auth/logout', { token: ALICE_TOKEN_ONE });
    expect(aliceLogout.status).toBe(204);
  });

  it('revokes a named owned session idempotently without logging out other sessions', async () => {
    const first = await api(`/auth/sessions/${SESSION_A2}`, {
      method: 'DELETE',
      token: ALICE_TOKEN_ONE,
    });
    expect(first.status).toBe(204);
    expect(sessions.get(SESSION_A2)?.revokedAt).toEqual(NOW);
    expect(refreshTokens.get('refresh-a2-1')?.revokedAt).toEqual(NOW);
    expect(sessions.get(SESSION_A1)?.revokedAt).toBeNull();

    const replay = await api(`/auth/sessions/${SESSION_A2}`, {
      method: 'DELETE',
      token: ALICE_TOKEN_ONE,
    });
    expect(replay.status).toBe(204);
    expect(sessions.get(SESSION_A2)?.revokedAt).toEqual(NOW);

    const revokedToken = await api('/auth/logout', { token: ALICE_TOKEN_TWO });
    expect(revokedToken.status).toBe(401);
    const activeToken = await api('/auth/logout', { token: ALICE_TOKEN_ONE });
    expect(activeToken.status).toBe(204);
  });

  it('rolls back the session update when credential revocation fails (controlled transaction double)', async () => {
    failNextTokenRevalidation = true;

    const failed = await api('/auth/logout', { token: ALICE_TOKEN_ONE });
    expect(failed.status).toBe(500);
    expect(errorCode(failed.body)).toBe('INTERNAL_ERROR');
    expect(failed.text).not.toContain(ALICE_TOKEN_ONE);
    expect(sessions.get(SESSION_A1)?.revokedAt).toBeNull();
    expect(refreshTokens.get('refresh-a1-1')?.revokedAt).toBeNull();
    expect(sessions.get(SESSION_A2)?.revokedAt).toBeNull();

    // The same token is still accepted after rollback, proving no partial revoke.
    const retry = await api('/auth/logout-all', { token: ALICE_TOKEN_ONE });
    expect(retry.status).toBe(204);
    expect(sessions.get(SESSION_A1)?.revokedAt).toEqual(NOW);
  });

  it('never returns or logs access tokens or refresh-token hashes', async () => {
    const logout = await api('/auth/logout', { token: ALICE_TOKEN_ONE });
    const logoutAll = await api('/auth/logout-all', { token: BOB_TOKEN_ONE });
    expect(logout.status).toBe(204);
    expect(logoutAll.status).toBe(204);

    const output = [logout.text, logoutAll.text, ...logLines].join('\n');
    for (const secret of [
      ALICE_TOKEN_ONE,
      ALICE_TOKEN_TWO,
      BOB_TOKEN_ONE,
      'hash-refresh-a1-1',
      'hash-refresh-a1-old',
      'hash-refresh-a2-1',
      'hash-refresh-b1-1',
    ]) {
      expect(output).not.toContain(secret);
    }
  });
});
