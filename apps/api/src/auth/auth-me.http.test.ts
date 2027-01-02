/**
 * ADMIN-04 HTTP contract tests for GET /api/v1/auth/me.
 *
 * Real wiring: AuthController, AuthProfileService, AuthGuard,
 * PermissionsGuard, validation pipe, error filter and
 * AuthorizationResolutionService. Test doubles are limited to persistence,
 * clock, token verification and the session lookup. No database is used.
 */

import 'reflect-metadata';

import { Writable } from 'node:stream';

import { Module } from '@nestjs/common';
import { APP_GUARD, NestFactory, Reflector } from '@nestjs/core';

import type { INestApplication } from '@nestjs/common';
import type { DestinationStream } from 'pino';
import { AUTHORIZATION_ROLES } from '@xdealer/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { configureApplication } from '../app.factory.js';
import {
  ACCESS_TOKEN_VERIFIER,
  type AccessTokenVerifier,
  type VerifiedAccessTokenClaims,
} from './access-token-verifier.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthProfileService } from './auth-profile.service.js';
import { AuthRepository } from './auth.repository.js';
import { PermissionsGuard } from './permissions.guard.js';
import { PersistedAuthorizationProvider } from './persisted-authorization.provider.js';
import { SessionService } from './session.service.js';
import { CLOCK } from '../common/clock.js';
import { AUTHORIZATION_PROVIDER } from '../common/authorization.js';
import { AuthorizationResolutionService } from '../companies/authorization-resolution.service.js';
import { loadConfig } from '../config/env.js';
import { createAppLogger } from '../logging/logger.js';
import { PrismaService } from '../prisma/prisma.service.js';

const NOW = new Date('2026-12-31T12:00:00.000Z');
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);

const ACTOR = '11111111-1111-4111-8111-111111111111';
const OTHER_USER = '22222222-2222-4222-8222-222222222222';
const SESSION_ID = '33333333-3333-4333-8333-333333333333';
const COMPANY_ID = '44444444-4444-4444-8444-444444444444';
const TOKEN = 'auth-me-token';

const ENV: Record<string, string> = {
  NODE_ENV: 'development',
  PORT: '4000',
  API_BASE_URL: 'http://localhost:4000',
  WEB_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
};

interface RoleRow {
  readonly scope: 'platform' | 'company';
  readonly codes: readonly string[];
}

interface PlatformAssignment {
  readonly userId: string;
  readonly revokedAt: Date | null;
  readonly role: RoleRow;
}

interface GrantRow {
  readonly userId: string;
  readonly companyId: string | null;
  readonly code: string;
  readonly expiresAt: Date;
  readonly revokedAt: Date | null;
}

function functionRole(code: 'super_admin' | 'dealer_moderator' | 'dealer_owner'): RoleRow {
  const role = AUTHORIZATION_ROLES.find((item) => item.code === code);
  if (role === undefined) {
    throw new Error(`missing shared role ${code}`);
  }
  return { scope: role.scope, codes: role.permissions };
}

function platformRole(codes: readonly string[]): RoleRow {
  return { scope: 'platform', codes };
}

function companyRole(codes: readonly string[]): RoleRow {
  return { scope: 'company', codes };
}

function roleSelection(role: RoleRow) {
  return {
    scope: role.scope,
    rolePermissions: role.codes.map((code) => ({ permission: { code } })),
  };
}

function grantSelection(grant: GrantRow) {
  return {
    companyId: grant.companyId,
    expiresAt: grant.expiresAt,
    revokedAt: grant.revokedAt,
    permission: { code: grant.code },
  };
}

const state = {
  actorId: ACTOR,
  sessionRevoked: false,
  sessionExpired: false,
  user: {
    id: ACTOR,
    status: 'active',
    deletedAt: null as Date | null,
  },
  platformAssignments: [] as PlatformAssignment[],
  grants: [] as GrantRow[],
  membership: null as {
    id: string;
    companyId: string;
    userId: string;
    status: string;
    role: RoleRow;
  } | null,
};

const tokens = new Map<string, Record<string, unknown>>();

function issueToken(
  token: string,
  options: {
    readonly sub?: string;
    readonly sid?: string;
    readonly iatOffset?: number;
    readonly expOffset?: number;
    readonly extra?: Record<string, unknown>;
  } = {},
): void {
  const sid = options.sid ?? SESSION_ID;
  tokens.set(token, {
    sub: options.sub ?? state.actorId,
    sid,
    iat: NOW_SECONDS + (options.iatOffset ?? -60),
    exp: NOW_SECONDS + (options.expOffset ?? 300),
    iss: 'xdealer-api',
    aud: 'xdealer-api',
    client_id: 'xdealer-web',
    jti: '66666666-6666-4666-8666-666666666666',
    ...(options.extra ?? {}),
  });
}

const fakePrisma = {
  user: {
    findFirst: vi.fn(async (args: { where?: { id?: string; status?: string; deletedAt?: null } }) => {
      if (state.user.status !== 'active' || state.user.deletedAt !== null) {
        return null;
      }
      if (args.where?.id !== state.actorId) {
        return null;
      }
      return { id: state.actorId, status: 'active', deletedAt: null };
    }),
  },
  userSession: {
    findFirst: vi.fn(async (args: { where?: { id?: string; userId?: string } }) => {
      if (args.where?.id !== SESSION_ID || args.where.userId !== state.actorId) {
        return null;
      }
      return {
        id: SESSION_ID,
        userId: state.actorId,
        revokedAt: state.sessionRevoked ? NOW : null,
        expiresAt: state.sessionExpired
          ? new Date(NOW.getTime() - 1_000)
          : new Date(NOW.getTime() + 86_400_000),
        user: {
          id: state.actorId,
          status: state.user.status,
          deletedAt: state.user.deletedAt,
        },
      };
    }),
  },
  companyMember: {
    findFirst: vi.fn(
      async (args: { where?: { companyId?: string; userId?: string; status?: string } }) => {
        const membership = state.membership;
        if (membership === null) {
          return null;
        }
        if (
          args.where?.companyId !== undefined &&
          membership.companyId !== args.where.companyId
        ) {
          return null;
        }
        if (args.where?.userId !== undefined && membership.userId !== args.where.userId) {
          return null;
        }
        if (args.where?.status !== undefined && membership.status !== args.where.status) {
          return null;
        }
        return {
          id: membership.id,
          companyId: membership.companyId,
          userId: membership.userId,
          status: membership.status,
          role: roleSelection(membership.role),
        };
      },
    ),
  },
  userRole: {
    findMany: vi.fn(
      async (args: {
        where?: { userId?: string; revokedAt?: null; role?: { scope?: string } };
      }) =>
        state.platformAssignments
          .filter(
            (assignment) =>
              (args.where?.userId === undefined || assignment.userId === args.where.userId) &&
              (args.where?.revokedAt !== null || assignment.revokedAt === null) &&
              (args.where?.role?.scope === undefined ||
                assignment.role.scope === args.where.role.scope),
          )
          .map((assignment) => ({
            userId: assignment.userId,
            revokedAt: assignment.revokedAt,
            role: roleSelection(assignment.role),
          })),
    ),
  },
  userPermission: {
    findMany: vi.fn(
      async (args: {
        where?: {
          userId?: string;
          companyId?: string | null;
          revokedAt?: null;
          OR?: readonly { companyId?: string | null }[];
        };
      }) =>
        state.grants
          .filter((grant) => {
            if (args.where?.userId !== undefined && grant.userId !== args.where.userId) {
              return false;
            }
            if (args.where?.revokedAt === null && grant.revokedAt !== null) {
              return false;
            }
            if (args.where?.companyId !== undefined) {
              if (args.where.companyId === null && grant.companyId !== null) {
                return false;
              }
              if (
                args.where.companyId !== null &&
                grant.companyId !== args.where.companyId
              ) {
                return false;
              }
            }
            if (
              Array.isArray(args.where?.OR) &&
              !args.where.OR.some((clause) => grant.companyId === clause.companyId)
            ) {
              return false;
            }
            return true;
          })
          .map(grantSelection),
    ),
  },
};

const resolution = new AuthorizationResolutionService(
  fakePrisma as unknown as PrismaService,
);
const realProvider = new PersistedAuthorizationProvider(resolution, () => NOW);

const fakeVerifier: AccessTokenVerifier = {
  verify: vi.fn(async (token: string): Promise<VerifiedAccessTokenClaims | null> => {
    const claims = tokens.get(token);
    return claims === undefined
      ? null
      : (claims as unknown as VerifiedAccessTokenClaims);
  }),
};

const fakeSessionService = {
  logoutCurrentSession: vi.fn(),
  revokeAllSessions: vi.fn(),
  revokeOwnedSession: vi.fn(),
};

@Module({
  controllers: [AuthController],
  providers: [
    { provide: PrismaService, useValue: fakePrisma },
    { provide: CLOCK, useValue: () => NOW },
    { provide: ACCESS_TOKEN_VERIFIER, useValue: fakeVerifier },
    { provide: Reflector, useValue: new Reflector() },
    { provide: SessionService, useValue: fakeSessionService },
    AuthRepository,
    AuthGuard,
    { provide: APP_GUARD, useExisting: AuthGuard },
    PermissionsGuard,
    { provide: APP_GUARD, useExisting: PermissionsGuard },
    { provide: AuthorizationResolutionService, useValue: resolution },
    { provide: AUTHORIZATION_PROVIDER, useValue: realProvider },
    AuthProfileService,
  ],
})
class AuthMeHttpModule {}

interface ApiResponse {
  readonly status: number;
  readonly body: Record<string, unknown>;
  readonly text: string;
  readonly headers: Headers;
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

async function api(
  path: string,
  options: { readonly token?: string; readonly headers?: Record<string, string> } = {},
): Promise<ApiResponse> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.token !== undefined) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  const response = await fetch(`${base}/api/v1${path}`, { method: 'GET', headers });
  const text = await response.text();
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    body = { raw: text };
  }
  return { status: response.status, body, text, headers: response.headers };
}

function errorCode(body: Record<string, unknown>): string | undefined {
  const error = body['error'];
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const code = (error as Record<string, unknown>)['code'];
  return typeof code === 'string' ? code : undefined;
}

function permissionsOf(body: Record<string, unknown>): unknown {
  const data = body['data'];
  if (typeof data !== 'object' || data === null) {
    return undefined;
  }
  return (data as Record<string, unknown>)['permissions'];
}

function assignPlatformRole(
  role: RoleRow,
  options: { readonly revokedAt?: Date | null } = {},
): void {
  state.platformAssignments.push({
    userId: state.actorId,
    revokedAt: options.revokedAt ?? null,
    role,
  });
}

function addGrant(
  code: string,
  options: {
    readonly companyId?: string | null;
    readonly expiresAt?: Date;
    readonly revokedAt?: Date | null;
  } = {},
): void {
  state.grants.push({
    userId: state.actorId,
    companyId: options.companyId ?? null,
    code,
    expiresAt: options.expiresAt ?? new Date(NOW.getTime() + 60_000),
    revokedAt: options.revokedAt ?? null,
  });
}

function addCompanyMembership(role: RoleRow): void {
  state.membership = {
    id: '77777777-7777-4777-8777-777777777777',
    companyId: COMPANY_ID,
    userId: state.actorId,
    status: 'active',
    role,
  };
}

beforeAll(async () => {
  app = await NestFactory.create(AuthMeHttpModule, { logger: false });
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
  tokens.clear();
  state.actorId = ACTOR;
  state.sessionRevoked = false;
  state.sessionExpired = false;
  state.user = { id: ACTOR, status: 'active', deletedAt: null };
  state.platformAssignments.length = 0;
  state.grants.length = 0;
  state.membership = null;
  issueToken(TOKEN);
});

describe('ADMIN-04 GET /auth/me HTTP contract', () => {
  describe('authentication enforcement', () => {
    it('returns 401 without a bearer token', async () => {
      const response = await api('/auth/me');
      expect(response.status).toBe(401);
      expect(errorCode(response.body)).toBe('AUTH_INVALID_TOKEN');
    });

    it('returns 401 for an invalid token', async () => {
      const response = await api('/auth/me', { token: 'not-a-token' });
      expect(response.status).toBe(401);
      expect(errorCode(response.body)).toBe('AUTH_INVALID_TOKEN');
    });

    it('returns 401 for an expired access token', async () => {
      issueToken('expired-token', { iatOffset: -600, expOffset: -120 });
      const response = await api('/auth/me', { token: 'expired-token' });
      expect(response.status).toBe(401);
      expect(errorCode(response.body)).toBe('AUTH_INVALID_TOKEN');
    });

    it('returns 401 for a revoked or expired persisted session', async () => {
      state.sessionRevoked = true;
      expect((await api('/auth/me', { token: TOKEN })).status).toBe(401);

      state.sessionRevoked = false;
      state.sessionExpired = true;
      expect((await api('/auth/me', { token: TOKEN })).status).toBe(401);
    });

    it.each([
      ['blocked', null],
      ['deleted', NOW],
      ['active with deletedAt', NOW],
    ] as const)('returns 401 for a suspended/deleted account: %s', async (label, deletedAt) => {
      const status = label === 'deleted' ? 'deleted' : label === 'blocked' ? 'blocked' : 'active';
      state.user = {
        id: ACTOR,
        status,
        deletedAt,
      };
      const response = await api('/auth/me', { token: TOKEN });
      expect(response.status).toBe(401);
      expect(errorCode(response.body)).toBe('AUTH_INVALID_TOKEN');
    });

    it('rejects a token that carries extra permission claims', async () => {
      issueToken('claims-token', {
        extra: { permissions: ['dealer:read'], roles: ['super_admin'] },
      });
      const response = await api('/auth/me', { token: 'claims-token' });
      expect(response.status).toBe(401);
      expect(errorCode(response.body)).toBe('AUTH_INVALID_TOKEN');
    });
  });

  describe('minimal profile and effective platform capabilities', () => {
    it('gives an ordinary authenticated user a minimal empty profile', async () => {
      const response = await api('/auth/me', { token: TOKEN });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        data: { id: ACTOR, permissions: [] },
      });
      expect(Object.keys(response.body)).toEqual(['data']);
      const data = response.body['data'] as Record<string, unknown>;
      expect(Object.keys(data).sort()).toEqual(['id', 'permissions']);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('pragma')).toBe('no-cache');
      for (const secret of [
        'role',
        'membership',
        'session',
        'token',
        'phone',
        'dealer',
        'grant',
      ]) {
        expect(response.text).not.toContain(secret);
      }
    });

    it('exposes dealer:read only for a read-only platform role', async () => {
      assignPlatformRole(platformRole(['dealer:read']));

      const response = await api('/auth/me', { token: TOKEN });

      expect(response.status).toBe(200);
      expect(permissionsOf(response.body)).toEqual(['dealer:read']);
    });

    it('exposes dealer:moderate only for a moderate-only platform role', async () => {
      assignPlatformRole(platformRole(['dealer:moderate']));

      const response = await api('/auth/me', { token: TOKEN });

      expect(response.status).toBe(200);
      expect(permissionsOf(response.body)).toEqual(['dealer:moderate']);
    });

    it('exposes deterministic ordered permissions for both capabilities', async () => {
      assignPlatformRole(functionRole('dealer_moderator'));

      const response = await api('/auth/me', { token: TOKEN });

      expect(response.status).toBe(200);
      expect(permissionsOf(response.body)).toEqual(['dealer:read', 'dealer:moderate']);
    });

    it('uses explicit super_admin catalog mappings and the capability allowlist', async () => {
      assignPlatformRole(functionRole('super_admin'));

      const response = await api('/auth/me', { token: TOKEN });

      expect(response.status).toBe(200);
      expect(permissionsOf(response.body)).toEqual(['dealer:read', 'dealer:moderate']);
      expect(response.text).not.toContain('role:manage');
      expect(response.text).not.toContain('settings:manage');
    });

    it('gives legacy super_admin without dealer permissions an empty list', async () => {
      assignPlatformRole(platformRole(['role:manage', 'settings:manage']));

      const response = await api('/auth/me', { token: TOKEN });

      expect(response.status).toBe(200);
      expect(permissionsOf(response.body)).toEqual([]);
    });

    it('keeps company memberships, company roles and company-scoped grants out of platform capabilities', async () => {
      addCompanyMembership(
        companyRole(['dealer:read', 'dealer:moderate', 'dealer:staff_manage']),
      );
      addGrant('dealer:read', { companyId: COMPANY_ID });
      addGrant('dealer:moderate', { companyId: COMPANY_ID });

      const response = await api('/auth/me', { token: TOKEN, headers: {
        'X-Company-Id': COMPANY_ID,
      } });

      expect(response.status).toBe(200);
      expect(permissionsOf(response.body)).toEqual([]);
      expect(fakePrisma.companyMember.findFirst).not.toHaveBeenCalled();
    });

    it('excludes expired and revoked individual grants', async () => {
      addGrant('dealer:read', { expiresAt: new Date(NOW.getTime() - 1) });
      addGrant('dealer:moderate', { revokedAt: new Date(NOW.getTime() - 1) });

      const response = await api('/auth/me', { token: TOKEN });

      expect(response.status).toBe(200);
      expect(permissionsOf(response.body)).toEqual([]);
    });

    it('deduplicates overlapping legitimate sources and keeps active ones effective', async () => {
      assignPlatformRole(platformRole(['dealer:read']));
      addGrant('dealer:read');
      addGrant('dealer:read', { expiresAt: new Date(NOW.getTime() - 1) });
      addGrant('dealer:moderate', { revokedAt: new Date(NOW.getTime() - 1) });

      const response = await api('/auth/me', { token: TOKEN });

      expect(response.status).toBe(200);
      expect(permissionsOf(response.body)).toEqual(['dealer:read']);

      state.grants.length = 0;
      state.platformAssignments.length = 0;
      assignPlatformRole(platformRole(['dealer:read']), {
        revokedAt: new Date(NOW.getTime() - 1),
      });
      addGrant('dealer:moderate');
      const grantOnly = await api('/auth/me', { token: TOKEN });
      expect(permissionsOf(grantOnly.body)).toEqual(['dealer:moderate']);
    });

    it('ignores client-supplied user identifiers and uses only the trusted principal', async () => {
      assignPlatformRole(platformRole(['dealer:read']));

      const response = await api(`/auth/me?userId=${OTHER_USER}`, {
        token: TOKEN,
        headers: {
          'X-User-Id': OTHER_USER,
          'X-Session-Id': '99999999-9999-4999-8999-999999999999',
        },
      });

      expect(response.status).toBe(200);
      const data = response.body['data'] as Record<string, unknown>;
      expect(data['id']).toBe(ACTOR);
      expect(response.text).not.toContain(OTHER_USER);
    });

    it('fails closed with 403 when permission resolution fails', async () => {
      fakePrisma.user.findFirst.mockRejectedValueOnce(new Error('resolution failure'));

      const response = await api('/auth/me', { token: TOKEN });

      expect(response.status).toBe(403);
      expect(errorCode(response.body)).toBe('AUTH_FORBIDDEN');
      expect(response.text).not.toContain('resolution failure');
    });
  });
});
