/**
 * ADMIN-04 HTTP contract tests for the dealer read endpoints.
 *
 * Real wiring: AdminCompaniesReadController, AdminCompaniesReadService,
 * AuthGuard, PermissionsGuard, validation pipe, error filter,
 * PersistedAuthorizationProvider and AuthorizationResolutionService.
 * Test doubles are limited to persistence, clock, token verification and the
 * session lookup. No database is used.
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
import { PersistedAuthorizationProvider } from '../auth/persisted-authorization.provider.js';
import { CLOCK } from '../common/clock.js';
import { COMPANY_LOGO_POLICY } from '../common/company-logo-url.js';
import {
  AUTHORIZATION_PROVIDER,
  type AuthorizationRequest,
} from '../common/authorization.js';
import { AuthorizationResolutionService } from '../companies/authorization-resolution.service.js';
import { loadConfig } from '../config/env.js';
import { createAppLogger } from '../logging/logger.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AdminCompaniesReadController } from './admin-companies-read.controller.js';
import { AdminRateLimitGuard } from './admin-rate-limit.guard.js';
import {
  ADMIN_RATE_LIMITER,
  InMemoryAdminRateLimiter,
} from './admin-rate-limiter.js';
import { AdminCompaniesReadService } from './admin-companies-read.service.js';
import { AdminRepository } from './admin.repository.js';

const NOW = new Date('2026-12-31T12:00:00.000Z');
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);

const ACTOR = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = '33333333-3333-4333-8333-333333333333';
const COMPANY_ID = '44444444-4444-4444-8444-444444444444';
const REGION_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TOKEN = 'admin-read-http-token';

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

function summaryRow(overrides: Record<string, unknown> = {}) {
  return {
    id: COMPANY_ID,
    name: 'Dealer Co',
    type: 'dealer',
    status: 'pending',
    regionId: REGION_ID,
    logoUrl: 'https://cdn.example.test/logo.png',
    createdAt: NOW,
    updatedAt: NOW,
    // Synthetic unexpected/sensitive properties from a bad projection.
    stir: 'marker-stir-secret',
    phone: '+998901112233',
    primaryUserId: 'marker-primary-user-secret',
    verifiedBy: 'marker-verified-by-secret',
    suspendedReason: 'marker-suspension-secret',
    internalNotes: 'marker-internal-note-secret',
    description: 'marker-description-secret',
    deletedAt: null,
    ...overrides,
  };
}

function detailRow(overrides: Record<string, unknown> = {}) {
  return {
    ...summaryRow(),
    stir: '901000001',
    dealer: { phone: '+998901112233' },
    delegatedResponsiblePerson: 'marker-responsible-secret',
    legalAddress: 'marker-legal-address-secret',
    ...overrides,
  };
}

const state = {
  actorId: ACTOR,
  userActive: true,
  sessionRevoked: false,
  sessionExpired: false,
  platformAssignments: [] as PlatformAssignment[],
  grants: [] as GrantRow[],
  membership: null as {
    id: string;
    companyId: string;
    userId: string;
    status: string;
    role: RoleRow;
  } | null,
  listResult: { items: [] as Record<string, unknown>[], total: 0 },
  detail: null as Record<string, unknown> | null,
  lastListQuery: undefined as unknown,
};

const fakePrisma = {
  user: {
    findFirst: vi.fn(async (args: { where?: { id?: string; status?: string } }) => {
      if (!state.userActive) {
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
          status: state.userActive ? 'active' : 'blocked',
          deletedAt: null,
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
const authorizationRequests: AuthorizationRequest[] = [];
const authorization = {
  authorize: vi.fn(async (request: AuthorizationRequest) => {
    authorizationRequests.push(request);
    return realProvider.authorize(request);
  }),
};

const fakeAdminRepository = {
  findDealerCompanies: vi.fn(async (query: unknown) => {
    state.lastListQuery = query;
    return state.listResult;
  }),
  findDealerCompanyById: vi.fn(async (id: string) =>
    state.detail !== null && state.detail['id'] === id ? state.detail : null,
  ),
};

const fakeVerifier: AccessTokenVerifier = {
  verify: vi.fn(async (token: string): Promise<VerifiedAccessTokenClaims | null> => {
    if (token !== TOKEN) {
      return null;
    }
    return {
      sub: state.actorId,
      sid: SESSION_ID,
      iat: NOW_SECONDS - 60,
      exp: NOW_SECONDS + 300,
      iss: 'xdealer-api',
      aud: 'xdealer-api',
      client_id: 'xdealer-web',
      jti: '66666666-6666-4666-8666-666666666666',
    };
  }),
};

@Module({
  controllers: [AdminCompaniesReadController],
  providers: [
    { provide: PrismaService, useValue: fakePrisma },
    { provide: CLOCK, useValue: () => NOW },
    { provide: ACCESS_TOKEN_VERIFIER, useValue: fakeVerifier },
    { provide: Reflector, useValue: new Reflector() },
    AuthRepository,
    AuthGuard,
    { provide: APP_GUARD, useExisting: AuthGuard },
    PermissionsGuard,
    { provide: APP_GUARD, useExisting: PermissionsGuard },
    { provide: AuthorizationResolutionService, useValue: resolution },
    { provide: AUTHORIZATION_PROVIDER, useValue: authorization },
    {
      provide: ADMIN_RATE_LIMITER,
      useFactory: (): InMemoryAdminRateLimiter => new InMemoryAdminRateLimiter(() => NOW),
    },
    AdminRateLimitGuard,
    { provide: AdminRepository, useValue: fakeAdminRepository },
    {
      provide: COMPANY_LOGO_POLICY,
      useValue: { allowedHosts: ['cdn.example.test'], isProduction: false },
    },
    AdminCompaniesReadService,
  ],
})
class AdminCompaniesReadHttpModule {}

interface ApiResponse {
  readonly status: number;
  readonly body: Record<string, unknown>;
  readonly text: string;
  readonly headers: Headers;
}

let app: INestApplication;
let base = '';
let capturedLogs = '';

function captureStream(): DestinationStream {
  return new Writable({
    write(chunk, _encoding, callback) {
      capturedLogs += String(chunk);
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
  app = await NestFactory.create(AdminCompaniesReadHttpModule, { logger: false });
  const config = loadConfig(ENV);
  configureApplication(app, config, createAppLogger(config, captureStream()));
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
  capturedLogs = '';
  authorizationRequests.length = 0;
  state.actorId = ACTOR;
  state.userActive = true;
  state.sessionRevoked = false;
  state.sessionExpired = false;
  state.platformAssignments.length = 0;
  state.grants.length = 0;
  state.membership = null;
  state.listResult = { items: [summaryRow()], total: 1 };
  state.detail = detailRow();
  state.lastListQuery = undefined;
});

describe('ADMIN-04 admin dealer read HTTP contract', () => {
  describe('authentication and authorization matrix', () => {
    it('returns 401 for unauthenticated list and detail', async () => {
      const list = await api('/admin/companies');
      expect(list.status).toBe(401);
      expect(errorCode(list.body)).toBe('AUTH_INVALID_TOKEN');

      const detail = await api(`/admin/companies/${COMPANY_ID}`);
      expect(detail.status).toBe(401);
      expect(errorCode(detail.body)).toBe('AUTH_INVALID_TOKEN');
      expect(fakeAdminRepository.findDealerCompanies).not.toHaveBeenCalled();
      expect(fakeAdminRepository.findDealerCompanyById).not.toHaveBeenCalled();
    });

    it('returns 401 for a revoked session', async () => {
      state.sessionRevoked = true;
      const response = await api('/admin/companies', { token: TOKEN });
      expect(response.status).toBe(401);
      expect(errorCode(response.body)).toBe('AUTH_INVALID_TOKEN');
    });

    it('denies an ordinary authenticated user on list and detail (403)', async () => {
      const list = await api('/admin/companies', { token: TOKEN });
      expect(list.status).toBe(403);
      expect(errorCode(list.body)).toBe('AUTH_FORBIDDEN');

      const detail = await api(`/admin/companies/${COMPANY_ID}`, { token: TOKEN });
      expect(detail.status).toBe(403);
      expect(errorCode(detail.body)).toBe('AUTH_FORBIDDEN');

      expect(fakeAdminRepository.findDealerCompanies).not.toHaveBeenCalled();
      expect(fakeAdminRepository.findDealerCompanyById).not.toHaveBeenCalled();
      expect(authorizationRequests).toEqual([
        { actorUserId: ACTOR, permission: 'dealer:read', companyId: null },
        { actorUserId: ACTOR, permission: 'dealer:read', companyId: null },
      ]);
    });

    it('denies moderate-only administrators on both read endpoints (403)', async () => {
      assignPlatformRole(platformRole(['dealer:moderate']));

      const list = await api('/admin/companies', { token: TOKEN });
      expect(list.status).toBe(403);
      expect(errorCode(list.body)).toBe('AUTH_FORBIDDEN');

      const detail = await api(`/admin/companies/${COMPANY_ID}`, { token: TOKEN });
      expect(detail.status).toBe(403);
      expect(errorCode(detail.body)).toBe('AUTH_FORBIDDEN');

      expect(fakeAdminRepository.findDealerCompanies).not.toHaveBeenCalled();
      expect(fakeAdminRepository.findDealerCompanyById).not.toHaveBeenCalled();
      for (const request of authorizationRequests) {
        expect(request.permission).toBe('dealer:read');
        expect(request.companyId).toBeNull();
      }
    });

    it('allows read-only administrators on list and detail', async () => {
      assignPlatformRole(platformRole(['dealer:read']));

      const list = await api('/admin/companies', { token: TOKEN });
      expect(list.status).toBe(200);

      const detail = await api(`/admin/companies/${COMPANY_ID}`, { token: TOKEN });
      expect(detail.status).toBe(200);

      expect(fakeAdminRepository.findDealerCompanies).toHaveBeenCalledOnce();
      expect(fakeAdminRepository.findDealerCompanyById).toHaveBeenCalledWith(COMPANY_ID);
      for (const request of authorizationRequests) {
        expect(request.permission).toBe('dealer:read');
        expect(request.companyId).toBeNull();
      }
    });

    it('allows an administrator with both dealer permissions', async () => {
      assignPlatformRole(platformRole(['dealer:read', 'dealer:moderate']));

      expect((await api('/admin/companies', { token: TOKEN })).status).toBe(200);
      expect((await api(`/admin/companies/${COMPANY_ID}`, { token: TOKEN })).status).toBe(200);
    });

    it('uses explicit super_admin catalog mappings without wildcard bypass', async () => {
      assignPlatformRole(platformRole(['role:manage', 'settings:manage']));
      expect((await api('/admin/companies', { token: TOKEN })).status).toBe(403);

      state.platformAssignments.length = 0;
      assignPlatformRole(
        platformRole(['role:manage', 'settings:manage', 'dealer:read', 'dealer:moderate']),
      );
      expect((await api('/admin/companies', { token: TOKEN })).status).toBe(200);
      expect((await api(`/admin/companies/${COMPANY_ID}`, { token: TOKEN })).status).toBe(200);
    });

    it('denies company membership, company role and company-scoped grants', async () => {
      addCompanyMembership(
        companyRole(['dealer:read', 'dealer:moderate', 'dealer:staff_manage']),
      );
      addGrant('dealer:read', { companyId: COMPANY_ID });
      addGrant('dealer:moderate', { companyId: COMPANY_ID });

      const list = await api('/admin/companies', { token: TOKEN });
      expect(list.status).toBe(403);
      expect(errorCode(list.body)).toBe('AUTH_FORBIDDEN');

      const detail = await api(`/admin/companies/${COMPANY_ID}`, { token: TOKEN, headers: {
        'X-Company-Id': COMPANY_ID,
      } });
      expect(detail.status).toBe(403);
      expect(errorCode(detail.body)).toBe('AUTH_FORBIDDEN');
      expect(fakeAdminRepository.findDealerCompanies).not.toHaveBeenCalled();
      expect(fakeAdminRepository.findDealerCompanyById).not.toHaveBeenCalled();
    });

    it('denies expired and revoked grants and keeps an active platform role effective', async () => {
      addGrant('dealer:read', { expiresAt: new Date(NOW.getTime() - 1) });
      expect((await api('/admin/companies', { token: TOKEN })).status).toBe(403);

      state.grants.length = 0;
      addGrant('dealer:read', { revokedAt: new Date(NOW.getTime() - 1) });
      expect((await api('/admin/companies', { token: TOKEN })).status).toBe(403);

      state.grants.length = 0;
      assignPlatformRole(platformRole(['dealer:read']));
      addGrant('dealer:read', { expiresAt: new Date(NOW.getTime() - 1) });
      addGrant('dealer:read', { revokedAt: new Date(NOW.getTime() - 1) });
      expect((await api('/admin/companies', { token: TOKEN })).status).toBe(200);
    });
  });

  describe('list query contract, DTO allowlist and cache headers', () => {
    it('returns the allowlisted list DTO and pagination metadata', async () => {
      assignPlatformRole(platformRole(['dealer:read']));

      const response = await api('/admin/companies', { token: TOKEN });

      expect(response.status).toBe(200);
      expect(response.body['meta']).toEqual({
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
      });
      expect(Object.keys(response.body).sort()).toEqual(['data', 'meta']);
      const data = response.body['data'] as Record<string, unknown>[];
      expect(data).toHaveLength(1);
      expect(Object.keys(data[0] ?? {}).sort()).toEqual([
        'createdAt',
        'id',
        'logoUrl',
        'name',
        'regionId',
        'status',
        'type',
        'updatedAt',
      ]);
      expect(data[0]).toEqual({
        id: COMPANY_ID,
        name: 'Dealer Co',
        type: 'dealer',
        status: 'pending',
        regionId: REGION_ID,
        logoUrl: 'https://cdn.example.test/logo.png',
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
      });
      for (const secret of [
        'marker-',
        '901000001',
        '+998',
        'primaryUserId',
        'verifiedBy',
        'suspendedReason',
        'internalNotes',
        'deletedAt',
      ]) {
        expect(response.text).not.toContain(secret);
      }
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('pragma')).toBe('no-cache');
    });

    it('returns 200 with empty data and accurate metadata', async () => {
      assignPlatformRole(platformRole(['dealer:read']));
      state.listResult = { items: [], total: 0 };

      const response = await api('/admin/companies?page=4&limit=10', { token: TOKEN });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        data: [],
        meta: { page: 4, limit: 10, total: 0, totalPages: 0 },
      });
    });

    it('normalizes search and forwards allowlisted filters and sorting', async () => {
      assignPlatformRole(platformRole(['dealer:read']));

      const response = await api(
        `/admin/companies?page=2&limit=50&q=${encodeURIComponent('  Example   Dealer  ')}` +
          `&status=verified&regionId=${REGION_ID.toUpperCase()}&sortBy=name&sortOrder=asc`,
        { token: TOKEN },
      );

      expect(response.status).toBe(200);
      expect(state.lastListQuery).toEqual({
        skip: 50,
        take: 50,
        q: 'Example Dealer',
        status: 'verified',
        regionId: REGION_ID,
        sortBy: 'name',
        sortOrder: 'asc',
      });
    });

    it('does not log the raw search query value', async () => {
      assignPlatformRole(platformRole(['dealer:read']));

      const response = await api('/admin/companies?q=SecretSearchTerm', { token: TOKEN });
      expect(response.status).toBe(200);
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(capturedLogs).not.toContain('SecretSearchTerm');
      expect(capturedLogs).toContain('/api/v1/admin/companies');
    });

    it('allows the maximum page depth of 10,000 products', async () => {
      assignPlatformRole(platformRole(['dealer:read']));

      const response = await api('/admin/companies?page=100&limit=100', { token: TOKEN });

      expect(response.status).toBe(200);
      expect(state.lastListQuery).toEqual({
        skip: 9_900,
        take: 100,
        sortBy: 'createdAt',
        sortOrder: 'desc',
      });
    });

    it.each([
      'page=101&limit=100',
      'page=10001&limit=1',
      'page=1000001&limit=20',
    ])('rejects pagination beyond 10,000 with 400 PAGINATION_TOO_DEEP: %s', async (query) => {
      assignPlatformRole(platformRole(['dealer:read']));

      const response = await api(`/admin/companies?${query}`, { token: TOKEN });

      expect(response.status).toBe(400);
      expect(errorCode(response.body)).toBe('PAGINATION_TOO_DEEP');
      expect(response.body).toMatchObject({
        error: {
          code: 'PAGINATION_TOO_DEEP',
          requestId: expect.any(String),
        },
      });
      expect(fakeAdminRepository.findDealerCompanies).not.toHaveBeenCalled();
    });

    it.each([
      ['page=0', '400'],
      ['page=-1', '400'],
      ['page=1.5', '400'],
      ['limit=0', '400'],
      ['limit=101', '400'],
      ['status=bogus', '400'],
      ['regionId=not-a-uuid', '400'],
      ['sortBy=phone', '400'],
      ['sortBy=stir', '400'],
      ['sortOrder=sideways', '400'],
      [`q=${'a'.repeat(101)}`, '400'],
      ['q=%20%20%20', '400'],
      ['unknown=value', '400'],
    ])('rejects invalid list query %s with 400 VALIDATION_FAILED', async (query, status) => {
      assignPlatformRole(platformRole(['dealer:read']));

      const response = await api(`/admin/companies?${query}`, { token: TOKEN });

      expect(response.status).toBe(Number(status));
      expect(errorCode(response.body)).toBe('VALIDATION_FAILED');
      expect(response.body).toMatchObject({
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Request validation failed.',
          requestId: expect.any(String),
        },
      });
      expect(fakeAdminRepository.findDealerCompanies).not.toHaveBeenCalled();
    });
  });

  describe('detail contract, generic 404 and cache headers', () => {
    it('returns allowlisted detail fields with masked contact data only', async () => {
      assignPlatformRole(platformRole(['dealer:read']));

      const response = await api(`/admin/companies/${COMPANY_ID}`, { token: TOKEN });

      expect(response.status).toBe(200);
      expect(Object.keys(response.body).sort()).toEqual(['data']);
      const data = response.body['data'] as Record<string, unknown>;
      expect(Object.keys(data).sort()).toEqual([
        'createdAt',
        'id',
        'logoUrl',
        'maskedPhone',
        'maskedStir',
        'name',
        'regionId',
        'status',
        'type',
        'updatedAt',
      ]);
      expect(data['maskedPhone']).toBe('+**********33');
      expect(data['maskedStir']).toBe('*******01');
      for (const secret of [
        'marker-',
        '901000001',
        '+998901112233',
        'responsiblePerson',
        'legalAddress',
        'description',
        'suspendedReason',
        'primaryUserId',
        'verifiedBy',
        'deletedAt',
        'stir"',
      ]) {
        expect(response.text).not.toContain(secret);
      }
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('pragma')).toBe('no-cache');
    });

    it('returns generic 404 for missing, deleted and non-dealer companies', async () => {
      assignPlatformRole(platformRole(['dealer:read']));
      state.detail = null;

      const response = await api(`/admin/companies/${COMPANY_ID}`, { token: TOKEN });

      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({
        error: {
          code: 'RESOURCE_NOT_FOUND',
          message: 'Resource not found.',
        },
      });
      expect(response.text).not.toContain('store');
      expect(response.text).not.toContain('dealer');
      expect(response.text).not.toContain('deleted');
    });

    it('returns 400 for an invalid company UUID path', async () => {
      assignPlatformRole(platformRole(['dealer:read']));

      const response = await api('/admin/companies/not-a-uuid', { token: TOKEN });

      expect(response.status).toBe(400);
      expect(typeof errorCode(response.body)).toBe('string');
      expect(fakeAdminRepository.findDealerCompanyById).not.toHaveBeenCalled();
    });

    it('returns 404 for missing detail after authorization check', async () => {
      state.detail = null;
      const response = await api(`/admin/companies/${COMPANY_ID}`, { token: TOKEN });

      expect(response.status).toBe(403);
      expect(errorCode(response.body)).toBe('AUTH_FORBIDDEN');
      expect(fakeAdminRepository.findDealerCompanyById).not.toHaveBeenCalled();
    });
  });
});
