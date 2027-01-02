/**
 * Cross-PR integration tests (ADMIN-03A): PR #10 dealer moderation security
 * and PR #11 authorization catalog behavior in one HTTP application.
 *
 * Real code: AdminController, AdminService, AuthGuard, PermissionsGuard,
 * validation pipe, error filter, PersistedAuthorizationProvider and
 * AuthorizationResolutionService. Test doubles are limited to persistence,
 * audit, clock, token verification and the HTTP session lookup. No database.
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
import { AuditService } from '../audit/audit.service.js';
import { AdminCompaniesReadController } from './admin-companies-read.controller.js';
import { AdminCompaniesReadService } from './admin-companies-read.service.js';
import { AdminController } from './admin.controller.js';
import { AdminRateLimitGuard } from './admin-rate-limit.guard.js';
import {
  ADMIN_RATE_LIMITER,
  InMemoryAdminRateLimiter,
} from './admin-rate-limiter.js';
import { AdminRepository } from './admin.repository.js';
import { AdminService } from './admin.service.js';
import { COMPANY_LOGO_POLICY } from '../common/company-logo-url.js';
import {
  ACCESS_TOKEN_VERIFIER,
  type AccessTokenVerifier,
  type VerifiedAccessTokenClaims,
} from '../auth/access-token-verifier.js';
import { AuthGuard } from '../auth/auth.guard.js';
import { AuthRepository } from '../auth/auth.repository.js';
import { PermissionsGuard } from '../auth/permissions.guard.js';
import { PersistedAuthorizationProvider } from '../auth/persisted-authorization.provider.js';
import { AuthorizationResolutionService } from '../companies/authorization-resolution.service.js';
import { CLOCK } from '../common/clock.js';
import {
  AUTHORIZATION_PROVIDER,
  type AuthorizationRequest,
} from '../common/authorization.js';
import { loadConfig } from '../config/env.js';
import { CompanyStatus, CompanyType } from '../generated/prisma/enums.js';
import { createAppLogger } from '../logging/logger.js';
import { PrismaService } from '../prisma/prisma.service.js';

const NOW = new Date('2026-12-31T12:00:00.000Z');
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);

const MODERATOR_USER = '11111111-1111-4111-8111-111111111111';
const OWNER_USER = '22222222-2222-4222-8222-222222222222';
const SESSION_ID = '33333333-3333-4333-8333-333333333333';
const COMPANY_ID = '44444444-4444-4444-8444-444444444444';
const TOKEN = 'integration-admin-token';

const ENV: Record<string, string> = {
  NODE_ENV: 'development',
  PORT: '4000',
  API_BASE_URL: 'http://localhost:4000',
  WEB_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
};

interface ActionCase {
  readonly action: string;
  readonly source: CompanyStatus;
  readonly resulting: CompanyStatus;
  readonly invalidSource: CompanyStatus;
  readonly auditAction: string;
  readonly body: Record<string, unknown>;
}

const ACTIONS: readonly ActionCase[] = [
  {
    action: 'approve',
    source: CompanyStatus.pending,
    resulting: CompanyStatus.verified,
    invalidSource: CompanyStatus.verified,
    auditAction: 'admin.company.verified',
    body: {},
  },
  {
    action: 'reject',
    source: CompanyStatus.pending,
    resulting: CompanyStatus.rejected,
    invalidSource: CompanyStatus.rejected,
    auditAction: 'admin.company.rejected',
    body: { reason: 'Incomplete documents' },
  },
  {
    action: 'suspend',
    source: CompanyStatus.verified,
    resulting: CompanyStatus.suspended,
    invalidSource: CompanyStatus.pending,
    auditAction: 'admin.company.suspended',
    body: { reason: 'Compliance review' },
  },
  {
    action: 'restore',
    source: CompanyStatus.suspended,
    resulting: CompanyStatus.verified,
    invalidSource: CompanyStatus.rejected,
    auditAction: 'admin.company.restored',
    body: {},
  },
  {
    action: 'reconsider',
    source: CompanyStatus.rejected,
    resulting: CompanyStatus.pending,
    invalidSource: CompanyStatus.verified,
    auditAction: 'admin.company.reconsidered',
    body: {},
  },
];

interface LockedCompanyRow {
  id: string;
  type: string;
  status: string;
  primaryUserId: string;
  verifiedAt: Date | null;
  verifiedBy: string | null;
  suspendedAt: Date | null;
  suspendedReason: string | null;
  deletedAt: Date | null;
}

function makeLockedCompany(overrides: Partial<LockedCompanyRow> = {}): LockedCompanyRow {
  return {
    id: COMPANY_ID,
    type: CompanyType.dealer,
    status: CompanyStatus.pending,
    primaryUserId: OWNER_USER,
    verifiedAt: null,
    verifiedBy: null,
    suspendedAt: null,
    suspendedReason: null,
    deletedAt: null,
    ...overrides,
  };
}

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

interface MembershipRow {
  readonly id: string;
  readonly companyId: string;
  readonly userId: string;
  readonly status: string;
  readonly role: RoleRow;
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
  actorId: MODERATOR_USER,
  locked: makeLockedCompany() as LockedCompanyRow | null,
  moderationMembership: null as { id: string; status: string } | null,
  updated: null as Record<string, unknown> | null,
};

const identity = {
  userActive: true,
  sessionRevoked: false,
  sessionExpired: false,
  platformAssignments: [] as PlatformAssignment[],
  grants: [] as GrantRow[],
  membership: null as MembershipRow | null,
};

const tx = { marker: 'admin-integration-transaction' };

const dealerReadRow = {
  id: COMPANY_ID,
  name: 'Dealer Co',
  type: CompanyType.dealer,
  status: CompanyStatus.pending,
  regionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  logoUrl: 'https://cdn.example.test/logo.png',
  createdAt: NOW,
  updatedAt: NOW,
  stir: '901000001',
  dealer: { phone: '+998901112233' },
  primaryUserId: 'marker-primary-user-secret',
  internalNotes: 'marker-internal-note-secret',
};

const fakeAdminRepository = {
  transaction: vi.fn(async (operation: (client: unknown) => Promise<unknown>) => operation(tx)),
  lockCompanyById: vi.fn(async () => (state.locked === null ? null : { ...state.locked })),
  findActiveCompanyMembership: vi.fn(async () => state.moderationMembership),
  findDealerCompanies: vi.fn(async () => ({ items: [dealerReadRow], total: 1 })),
  findDealerCompanyById: vi.fn(async (id: string) =>
    id === COMPANY_ID ? dealerReadRow : null,
  ),
  updateCompany: vi.fn(
    async (_tx: unknown, id: string, data: Record<string, unknown>) => {
      const base = state.locked ?? makeLockedCompany();
      const pick = (key: keyof LockedCompanyRow): unknown =>
        Object.hasOwn(data, key) ? data[key] : base[key];
      const updated: Record<string, unknown> = {
        id,
        type: base.type,
        name: 'Dealer Co',
        stir: 'marker-stir-secret',
        legalAddress: 'marker-legal-address-secret',
        regionId: null,
        districtId: null,
        logoUrl: null,
        description: null,
        status: pick('status'),
        verifiedAt: pick('verifiedAt'),
        verifiedBy: pick('verifiedBy'),
        suspendedAt: pick('suspendedAt'),
        suspendedReason: pick('suspendedReason'),
        primaryUserId: base.primaryUserId,
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
        phone: '+998901112233',
        telegramUsername: 'marker_telegram_secret',
        telegramId: 'marker-telegram-id-secret',
        internalNotes: 'marker-internal-note-secret',
        auditMetadata: { marker: 'marker-audit-secret' },
        futureCompanyField: 'marker-future-field-secret',
      };
      state.updated = updated;
      return updated;
    },
  ),
};

const fakeAudit = {
  record: vi.fn(async (_tx: unknown, _auditInput: Record<string, unknown>) => ({})),
};

const fakeIdentityPrisma = {
  user: {
    findFirst: vi.fn(async (args: { where?: { id?: string; status?: string } }) => {
      if (!identity.userActive) {
        return null;
      }
      if (args.where?.id !== state.actorId) {
        return null;
      }
      if (args.where?.status === 'active') {
        return { id: state.actorId, status: 'active', deletedAt: null };
      }
      return { id: state.actorId, status: 'active', deletedAt: null };
    }),
  },
  companyMember: {
    findFirst: vi.fn(
      async (args: {
        where?: { companyId?: string; userId?: string; status?: string };
      }) => {
        const membership = identity.membership;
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
        return { ...membership, role: roleSelection(membership.role) };
      },
    ),
  },
  userRole: {
    findMany: vi.fn(
      async (args: {
        where?: { userId?: string; revokedAt?: null; role?: { scope?: string } };
      }) =>
        identity.platformAssignments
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
        identity.grants
          .filter((grant) => {
            if (args.where?.userId !== undefined && grant.userId !== args.where.userId) {
              return false;
            }
            if (args.where?.revokedAt === null && grant.revokedAt !== null) {
              return false;
            }
            if (
              args.where?.companyId !== undefined &&
              grant.companyId !== args.where.companyId
            ) {
              return false;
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
  userSession: {
    findFirst: vi.fn(async (args: { where?: { id?: string; userId?: string } }) => {
      if (!identity.userActive) {
        return null;
      }
      if (args.where?.id !== SESSION_ID || args.where.userId !== state.actorId) {
        return null;
      }
      return {
        id: SESSION_ID,
        userId: state.actorId,
        revokedAt: identity.sessionRevoked ? NOW : null,
        expiresAt: identity.sessionExpired
          ? new Date(NOW.getTime() - 1_000)
          : new Date(NOW.getTime() + 86_400_000),
        user: { id: state.actorId, status: 'active', deletedAt: null },
      };
    }),
  },
};

const resolution = new AuthorizationResolutionService(
  fakeIdentityPrisma as unknown as PrismaService,
);
const realProvider = new PersistedAuthorizationProvider(resolution, () => NOW);

const authorizationRequests: AuthorizationRequest[] = [];
const authorization = {
  authorize: vi.fn(async (request: AuthorizationRequest) => realProvider.authorize(request)),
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
  controllers: [AdminController, AdminCompaniesReadController],
  providers: [
    { provide: PrismaService, useValue: fakeIdentityPrisma },
    {
      provide: COMPANY_LOGO_POLICY,
      useValue: { allowedHosts: ['cdn.example.test'], isProduction: false },
    },
    { provide: CLOCK, useValue: () => NOW },
    {
      provide: ADMIN_RATE_LIMITER,
      useValue: new InMemoryAdminRateLimiter(() => NOW),
    },
    AdminRateLimitGuard,
    { provide: ACCESS_TOKEN_VERIFIER, useValue: fakeVerifier },
    { provide: Reflector, useValue: new Reflector() },
    AuthRepository,
    AuthGuard,
    { provide: APP_GUARD, useExisting: AuthGuard },
    PermissionsGuard,
    { provide: APP_GUARD, useExisting: PermissionsGuard },
    { provide: AuthorizationResolutionService, useValue: resolution },
    { provide: AUTHORIZATION_PROVIDER, useValue: authorization },
    { provide: AdminRepository, useValue: fakeAdminRepository },
    { provide: AuditService, useValue: fakeAudit },
    AdminService,
    AdminCompaniesReadService,
  ],
})
class AdminAuthorizationIntegrationModule {}

interface ApiResponse {
  readonly status: number;
  readonly body: Record<string, unknown>;
  readonly text: string;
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
  options: {
    readonly token?: string;
    readonly body?: unknown;
    readonly method?: 'GET' | 'POST';
  } = {},
): Promise<ApiResponse> {
  const headers: Record<string, string> = {};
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
    body = { raw: text };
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

function assignPlatformRole(
  role: RoleRow,
  options: { readonly userId?: string; readonly revokedAt?: Date | null } = {},
): void {
  identity.platformAssignments.push({
    userId: options.userId ?? state.actorId,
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
    readonly userId?: string;
  } = {},
): void {
  identity.grants.push({
    userId: options.userId ?? state.actorId,
    companyId: options.companyId ?? null,
    code,
    expiresAt: options.expiresAt ?? new Date(NOW.getTime() + 60_000),
    revokedAt: options.revokedAt ?? null,
  });
}

function addCompanyMembership(role: RoleRow): void {
  identity.membership = {
    id: '77777777-7777-4777-8777-777777777777',
    companyId: COMPANY_ID,
    userId: state.actorId,
    status: 'active',
    role,
  };
}

async function resolves(
  permission: string,
  companyId: string | null = null,
): Promise<boolean> {
  const decision = await realProvider.authorize({
    actorUserId: state.actorId,
    permission,
    companyId,
  });
  return decision.allowed;
}

beforeAll(async () => {
  app = await NestFactory.create(AdminAuthorizationIntegrationModule, { logger: false });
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
  state.actorId = MODERATOR_USER;
  state.locked = makeLockedCompany();
  state.moderationMembership = null;
  state.updated = null;
  identity.userActive = true;
  identity.sessionRevoked = false;
  identity.sessionExpired = false;
  identity.platformAssignments.length = 0;
  identity.grants.length = 0;
  identity.membership = null;
  authorizationRequests.length = 0;
  authorization.authorize.mockImplementation(async (request: AuthorizationRequest) => {
    authorizationRequests.push(request);
    return realProvider.authorize(request);
  });
});

describe('integrated moderation and authorization contracts (ADMIN-03A)', () => {
  describe('A. read-only administrator', () => {
    it.each(ACTIONS)(
      'denies %s with dealer:read only and writes no mutation or audit',
      async (testCase) => {
        assignPlatformRole(platformRole(['dealer:read']));
        state.locked = makeLockedCompany({ status: testCase.source });

        expect(await resolves('dealer:read')).toBe(true);
        expect(await resolves('dealer:moderate')).toBe(false);

        const response = await api(`/admin/companies/${COMPANY_ID}/${testCase.action}`, {
          token: TOKEN,
          body: testCase.body,
        });

        expect(response.status).toBe(403);
        expect(errorCode(response.body)).toBe('AUTH_FORBIDDEN');
        expect(fakeAdminRepository.transaction).not.toHaveBeenCalled();
        expect(fakeAdminRepository.updateCompany).not.toHaveBeenCalled();
        expect(fakeAudit.record).not.toHaveBeenCalled();
        expect(authorizationRequests).toEqual([
          {
            actorUserId: MODERATOR_USER,
            permission: 'dealer:moderate',
            companyId: null,
          },
        ]);
      },
    );
  });

  describe('B. moderate-only administrator', () => {
    it.each(ACTIONS)(
      'allows %s without dealer:read and returns only id and status',
      async (testCase) => {
        assignPlatformRole(platformRole(['dealer:moderate']));
        state.locked = makeLockedCompany({ status: testCase.source });

        expect(await resolves('dealer:moderate')).toBe(true);
        expect(await resolves('dealer:read')).toBe(false);

        const response = await api(`/admin/companies/${COMPANY_ID}/${testCase.action}`, {
          token: TOKEN,
          body: testCase.body,
        });

        expect(response.status).toBe(201);
        expect(response.body).toEqual({
          data: { id: COMPANY_ID, status: testCase.resulting },
        });
        expect(Object.keys(response.body)).toEqual(['data']);
        const data = response.body['data'] as Record<string, unknown>;
        expect(Object.keys(data).sort()).toEqual(['id', 'status']);
        expect(response.text).not.toContain('marker-');
        expect(response.text).not.toContain('Dealer Co');
        expect(fakeAdminRepository.updateCompany).toHaveBeenCalledOnce();
        expect(fakeAudit.record).toHaveBeenCalledWith(
          tx,
          expect.objectContaining({
            actorUserId: MODERATOR_USER,
            action: testCase.auditAction,
            entityType: 'Company',
            entityId: COMPANY_ID,
            companyId: COMPANY_ID,
          }),
        );
        for (const request of authorizationRequests) {
          expect(request.permission).toBe('dealer:moderate');
          expect(request.companyId).toBeNull();
        }
      },
    );
  });

  describe('C. administrator with both permissions', () => {
    it('resolves both permissions and still enforces self-moderation', async () => {
      assignPlatformRole(functionRole('dealer_moderator'));
      state.locked = makeLockedCompany({ primaryUserId: MODERATOR_USER });

      expect(await resolves('dealer:read')).toBe(true);
      expect(await resolves('dealer:moderate')).toBe(true);

      const response = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });

      expect(response.status).toBe(403);
      expect(errorCode(response.body)).toBe('AUTH_FORBIDDEN');
      expect(fakeAdminRepository.updateCompany).not.toHaveBeenCalled();
      expect(fakeAudit.record).not.toHaveBeenCalled();
    });

    it('resolves both permissions and still enforces the transition graph', async () => {
      assignPlatformRole(functionRole('dealer_moderator'));
      state.locked = makeLockedCompany({ status: CompanyStatus.verified });

      expect(await resolves('dealer:read')).toBe(true);
      expect(await resolves('dealer:moderate')).toBe(true);

      const response = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });

      expect(response.status).toBe(409);
      expect(errorCode(response.body)).toBe('CONFLICT');
      expect(fakeAdminRepository.updateCompany).not.toHaveBeenCalled();
      expect(fakeAudit.record).not.toHaveBeenCalled();
    });
  });

  describe('D. company-only administrator-like grants', () => {
    it.each(ACTIONS)(
      'company-scoped dealer permissions cannot authorize platform %s',
      async (testCase) => {
        addCompanyMembership(
          companyRole(['dealer:read', 'dealer:moderate', 'dealer:staff_manage']),
        );
        addGrant('dealer:read', { companyId: COMPANY_ID });
        addGrant('dealer:moderate', { companyId: COMPANY_ID });
        state.locked = makeLockedCompany({ status: testCase.source });

        expect(await resolves('dealer:read')).toBe(false);
        expect(await resolves('dealer:moderate')).toBe(false);
        expect(await resolves('dealer:read', COMPANY_ID)).toBe(false);
        expect(await resolves('dealer:moderate', COMPANY_ID)).toBe(false);
        expect(await resolves('dealer:staff_manage', COMPANY_ID)).toBe(true);

        const response = await api(`/admin/companies/${COMPANY_ID}/${testCase.action}`, {
          token: TOKEN,
          body: testCase.body,
        });

        expect(response.status).toBe(403);
        expect(errorCode(response.body)).toBe('AUTH_FORBIDDEN');
        expect(fakeAdminRepository.transaction).not.toHaveBeenCalled();
        expect(fakeAdminRepository.updateCompany).not.toHaveBeenCalled();
        expect(fakeAudit.record).not.toHaveBeenCalled();
        expect(authorizationRequests).toEqual([
          {
            actorUserId: MODERATOR_USER,
            permission: 'dealer:moderate',
            companyId: null,
          },
        ]);
      },
    );
  });

  describe('E. dealer owner and active company member', () => {
    it('dealer_owner company membership grants no platform moderation privilege', async () => {
      state.actorId = OWNER_USER;
      addCompanyMembership(functionRole('dealer_owner'));
      state.locked = makeLockedCompany({ primaryUserId: MODERATOR_USER });

      expect(await resolves('dealer:read')).toBe(false);
      expect(await resolves('dealer:moderate')).toBe(false);

      const response = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });

      expect(response.status).toBe(403);
      expect(errorCode(response.body)).toBe('AUTH_FORBIDDEN');
      expect(fakeAdminRepository.transaction).not.toHaveBeenCalled();
      expect(fakeAdminRepository.updateCompany).not.toHaveBeenCalled();
      expect(fakeAudit.record).not.toHaveBeenCalled();
    });

    it('a platform moderator who is the primary owner is blocked from self-moderation', async () => {
      assignPlatformRole(functionRole('dealer_moderator'));
      state.locked = makeLockedCompany({ primaryUserId: MODERATOR_USER });

      expect(await resolves('dealer:moderate')).toBe(true);

      const response = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });

      expect(response.status).toBe(403);
      expect(errorCode(response.body)).toBe('AUTH_FORBIDDEN');
      expect(fakeAdminRepository.updateCompany).not.toHaveBeenCalled();
      expect(fakeAudit.record).not.toHaveBeenCalled();
    });

    it('a platform moderator with active company membership is blocked', async () => {
      assignPlatformRole(functionRole('dealer_moderator'));
      state.moderationMembership = { id: 'member-active', status: 'active' };

      expect(await resolves('dealer:moderate')).toBe(true);

      const response = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });

      expect(response.status).toBe(403);
      expect(errorCode(response.body)).toBe('AUTH_FORBIDDEN');
      expect(fakeAdminRepository.updateCompany).not.toHaveBeenCalled();
      expect(fakeAudit.record).not.toHaveBeenCalled();
    });
  });

  describe('F. expired and revoked grants', () => {
    it('an expired individual grant contributes no moderation access', async () => {
      addGrant('dealer:moderate', { expiresAt: new Date(NOW.getTime() - 1) });

      expect(await resolves('dealer:moderate')).toBe(false);

      const response = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });

      expect(response.status).toBe(403);
      expect(errorCode(response.body)).toBe('AUTH_FORBIDDEN');
      expect(fakeAdminRepository.transaction).not.toHaveBeenCalled();
      expect(fakeAdminRepository.updateCompany).not.toHaveBeenCalled();
      expect(fakeAudit.record).not.toHaveBeenCalled();
    });

    it('a revoked individual grant contributes no moderation access', async () => {
      addGrant('dealer:moderate', { revokedAt: new Date(NOW.getTime() - 1) });

      expect(await resolves('dealer:moderate')).toBe(false);

      const response = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });

      expect(response.status).toBe(403);
      expect(errorCode(response.body)).toBe('AUTH_FORBIDDEN');
      expect(fakeAdminRepository.transaction).not.toHaveBeenCalled();
      expect(fakeAdminRepository.updateCompany).not.toHaveBeenCalled();
      expect(fakeAudit.record).not.toHaveBeenCalled();
    });

    it('an active platform role remains effective beside an expired or revoked grant', async () => {
      assignPlatformRole(functionRole('dealer_moderator'));
      addGrant('dealer:moderate', { expiresAt: new Date(NOW.getTime() - 1) });
      addGrant('dealer:moderate', { revokedAt: new Date(NOW.getTime() - 1) });

      expect(await resolves('dealer:moderate')).toBe(true);

      const response = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });

      expect(response.status).toBe(201);
      expect(response.body).toEqual({
        data: { id: COMPANY_ID, status: CompanyStatus.verified },
      });
      expect(fakeAdminRepository.updateCompany).toHaveBeenCalledOnce();
      expect(fakeAudit.record).toHaveBeenCalledOnce();
    });

    it('an active individual grant remains effective beside a revoked platform role', async () => {
      assignPlatformRole(functionRole('dealer_moderator'), {
        revokedAt: new Date(NOW.getTime() - 1),
      });
      addGrant('dealer:moderate');

      expect(await resolves('dealer:moderate')).toBe(true);

      const response = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });

      expect(response.status).toBe(201);
      expect(fakeAdminRepository.updateCompany).toHaveBeenCalledOnce();
      expect(fakeAudit.record).toHaveBeenCalledOnce();
    });
  });

  describe('G. Super Admin', () => {
    it('uses explicit mapped permissions and still enforces business restrictions', async () => {
      assignPlatformRole(functionRole('super_admin'));

      expect(await resolves('dealer:read')).toBe(true);
      expect(await resolves('dealer:moderate')).toBe(true);

      const approved = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });

      expect(approved.status).toBe(201);
      expect(approved.body).toEqual({
        data: { id: COMPANY_ID, status: CompanyStatus.verified },
      });
      expect(fakeAdminRepository.updateCompany).toHaveBeenCalledOnce();
      expect(fakeAudit.record).toHaveBeenCalledOnce();

      state.locked = makeLockedCompany({ primaryUserId: MODERATOR_USER });
      const selfModeration = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });

      expect(selfModeration.status).toBe(403);
      expect(errorCode(selfModeration.body)).toBe('AUTH_FORBIDDEN');
      expect(fakeAdminRepository.updateCompany).toHaveBeenCalledOnce();
      expect(fakeAudit.record).toHaveBeenCalledOnce();
    });

    it('legacy Super Admin without dealer permissions is denied (no wildcard bypass)', async () => {
      assignPlatformRole(platformRole(['role:manage', 'settings:manage']));

      expect(await resolves('dealer:moderate')).toBe(false);
      expect(await resolves('dealer:read')).toBe(false);

      const response = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });

      expect(response.status).toBe(403);
      expect(errorCode(response.body)).toBe('AUTH_FORBIDDEN');
      expect(fakeAdminRepository.transaction).not.toHaveBeenCalled();
      expect(fakeAdminRepository.updateCompany).not.toHaveBeenCalled();
      expect(fakeAudit.record).not.toHaveBeenCalled();
    });
  });

  describe('H. non-dealer company', () => {
    it.each(ACTIONS)(
      'valid dealer:moderate cannot override the dealer-only gate for %s',
      async (testCase) => {
        assignPlatformRole(functionRole('dealer_moderator'));
        state.locked = makeLockedCompany({
          type: CompanyType.store,
          status: testCase.source,
          primaryUserId: OWNER_USER,
        });

        expect(await resolves('dealer:moderate')).toBe(true);

        const response = await api(`/admin/companies/${COMPANY_ID}/${testCase.action}`, {
          token: TOKEN,
          body: testCase.body,
        });

        expect(response.status).toBe(404);
        expect(errorCode(response.body)).toBe('RESOURCE_NOT_FOUND');
        expect(response.text).not.toContain('store');
        expect(response.text).not.toContain('Dealer Co');
        expect(fakeAdminRepository.updateCompany).not.toHaveBeenCalled();
        expect(fakeAudit.record).not.toHaveBeenCalled();
      },
    );
  });

  describe('J. integrated read and mutation acceptance matrix', () => {
    it('rejects unauthenticated read and mutation requests with 401', async () => {
      const list = await api('/admin/companies', { method: 'GET' });
      const detail = await api(`/admin/companies/${COMPANY_ID}`, { method: 'GET' });
      const mutation = await api(`/admin/companies/${COMPANY_ID}/approve`, { body: {} });

      expect(list.status).toBe(401);
      expect(detail.status).toBe(401);
      expect(mutation.status).toBe(401);
      expect(fakeAdminRepository.findDealerCompanies).not.toHaveBeenCalled();
      expect(fakeAdminRepository.transaction).not.toHaveBeenCalled();
    });

    it('denies an authenticated ordinary user all admin reads and moderation', async () => {
      const list = await api('/admin/companies', { token: TOKEN, method: 'GET' });
      const detail = await api(`/admin/companies/${COMPANY_ID}`, {
        token: TOKEN,
        method: 'GET',
      });
      const mutation = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });

      expect(list.status).toBe(403);
      expect(detail.status).toBe(403);
      expect(mutation.status).toBe(403);
      expect(errorCode(list.body)).toBe('AUTH_FORBIDDEN');
      expect(fakeAdminRepository.findDealerCompanies).not.toHaveBeenCalled();
      expect(fakeAdminRepository.transaction).not.toHaveBeenCalled();
    });

    it('allows dealer:read only for list/detail and denies all five mutations', async () => {
      assignPlatformRole(platformRole(['dealer:read']));

      const list = await api('/admin/companies', { token: TOKEN, method: 'GET' });
      const detail = await api(`/admin/companies/${COMPANY_ID}`, {
        token: TOKEN,
        method: 'GET',
      });

      expect(list.status).toBe(200);
      const items = (list.body as { data: Array<Record<string, unknown>> }).data;
      expect(items).toHaveLength(1);
      expect(items[0]?.['logoUrl']).toBe('https://cdn.example.test/logo.png');
      expect(detail.status).toBe(200);
      const detailData = (detail.body as { data: Record<string, unknown> }).data;
      expect(detailData['maskedPhone']).toBe('+**********33');
      expect(detailData['maskedStir']).toBe('*******01');
      expect(detail.text).not.toContain('marker-');
      expect(detail.text).not.toContain('+998901112233');
      expect(detail.text).not.toContain('901000001');

      for (const testCase of ACTIONS) {
        state.locked = makeLockedCompany({ status: testCase.source });
        const response = await api(`/admin/companies/${COMPANY_ID}/${testCase.action}`, {
          token: TOKEN,
          body: testCase.body,
        });
        expect(response.status).toBe(403);
      }
      expect(fakeAdminRepository.updateCompany).not.toHaveBeenCalled();
      expect(fakeAudit.record).not.toHaveBeenCalled();
    });

    it('allows dealer:moderate only for moderation and denies list/detail', async () => {
      assignPlatformRole(platformRole(['dealer:moderate']));
      state.locked = makeLockedCompany({ status: CompanyStatus.pending });

      const list = await api('/admin/companies', { token: TOKEN, method: 'GET' });
      const detail = await api(`/admin/companies/${COMPANY_ID}`, {
        token: TOKEN,
        method: 'GET',
      });
      const approve = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });

      expect(list.status).toBe(403);
      expect(detail.status).toBe(403);
      expect(approve.status).toBe(201);
      expect(approve.body).toEqual({
        data: { id: COMPANY_ID, status: CompanyStatus.verified },
      });
      expect(fakeAdminRepository.findDealerCompanies).not.toHaveBeenCalled();
      expect(fakeAdminRepository.findDealerCompanyById).not.toHaveBeenCalled();
    });

    it('allows both dealer permissions through the dealer_moderator role', async () => {
      assignPlatformRole(functionRole('dealer_moderator'));
      state.locked = makeLockedCompany({ status: CompanyStatus.pending });

      const list = await api('/admin/companies', { token: TOKEN, method: 'GET' });
      const detail = await api(`/admin/companies/${COMPANY_ID}`, {
        token: TOKEN,
        method: 'GET',
      });
      const approve = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });

      expect(list.status).toBe(200);
      expect(detail.status).toBe(200);
      expect(approve.status).toBe(201);
    });

    it('denies platform reads and mutations to company-scope and dealer_owner membership', async () => {
      addCompanyMembership(functionRole('dealer_owner'));
      addGrant('dealer:read', { companyId: COMPANY_ID });
      addGrant('dealer:moderate', { companyId: COMPANY_ID });

      const list = await api('/admin/companies', { token: TOKEN, method: 'GET' });
      const detail = await api(`/admin/companies/${COMPANY_ID}`, {
        token: TOKEN,
        method: 'GET',
      });
      const mutation = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });

      expect(list.status).toBe(403);
      expect(detail.status).toBe(403);
      expect(mutation.status).toBe(403);
      expect(fakeAdminRepository.findDealerCompanies).not.toHaveBeenCalled();
      expect(fakeAdminRepository.transaction).not.toHaveBeenCalled();
    });

    it('applies explicit super_admin mappings to reads and mutations without bypassing restrictions', async () => {
      assignPlatformRole(functionRole('super_admin'));
      state.locked = makeLockedCompany({ status: CompanyStatus.pending });

      const list = await api('/admin/companies', { token: TOKEN, method: 'GET' });
      const detail = await api(`/admin/companies/${COMPANY_ID}`, {
        token: TOKEN,
        method: 'GET',
      });
      const approve = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });

      expect(list.status).toBe(200);
      expect(detail.status).toBe(200);
      expect(approve.status).toBe(201);
    });

    it('rejects reads and mutations when the account is inactive or deleted', async () => {
      assignPlatformRole(functionRole('dealer_moderator'));
      identity.userActive = false;

      const list = await api('/admin/companies', { token: TOKEN, method: 'GET' });
      const detail = await api(`/admin/companies/${COMPANY_ID}`, {
        token: TOKEN,
        method: 'GET',
      });
      const approve = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });

      expect([list.status, detail.status, approve.status]).toEqual([401, 401, 401]);
      expect(fakeAdminRepository.findDealerCompanies).not.toHaveBeenCalled();
      expect(fakeAdminRepository.transaction).not.toHaveBeenCalled();
    });

    it('denies reads and mutations for a revoked or expired session', async () => {
      assignPlatformRole(functionRole('dealer_moderator'));

      identity.sessionRevoked = true;
      const revokedList = await api('/admin/companies', { token: TOKEN, method: 'GET' });
      const revokedMutation = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });
      expect(revokedList.status).toBe(401);
      expect(revokedMutation.status).toBe(401);

      identity.sessionRevoked = false;
      identity.sessionExpired = true;
      const expiredDetail = await api(`/admin/companies/${COMPANY_ID}`, {
        token: TOKEN,
        method: 'GET',
      });
      const expiredMutation = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });
      expect(expiredDetail.status).toBe(401);
      expect(expiredMutation.status).toBe(401);
    });

    it('ignores expired and revoked grants for reads while preserving overlapping active sources', async () => {
      addGrant('dealer:read', { expiresAt: new Date(NOW.getTime() - 1) });
      const denied = await api('/admin/companies', { token: TOKEN, method: 'GET' });
      expect(denied.status).toBe(403);

      identity.grants.length = 0;
      addGrant('dealer:read', { revokedAt: new Date(NOW.getTime() - 1) });
      const revokedDenied = await api('/admin/companies', { token: TOKEN, method: 'GET' });
      expect(revokedDenied.status).toBe(403);

      identity.grants.length = 0;
      assignPlatformRole(platformRole(['dealer:read']));
      addGrant('dealer:read', { expiresAt: new Date(NOW.getTime() - 1) });
      addGrant('dealer:moderate');
      state.locked = makeLockedCompany({ status: CompanyStatus.pending });
      const list = await api('/admin/companies', { token: TOKEN, method: 'GET' });
      const approve = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });
      expect(list.status).toBe(200);
      expect(approve.status).toBe(201);
    });
  });

  describe('I. sensitive response minimization', () => {
    it('does not expose unexpected Company properties to a mutation caller', async () => {
      assignPlatformRole(platformRole(['dealer:moderate']));

      expect(await resolves('dealer:moderate')).toBe(true);
      expect(await resolves('dealer:read')).toBe(false);

      const response = await api(`/admin/companies/${COMPANY_ID}/approve`, {
        token: TOKEN,
        body: {},
      });

      expect(response.status).toBe(201);
      expect(response.body).toEqual({
        data: { id: COMPANY_ID, status: CompanyStatus.verified },
      });
      expect(Object.keys(response.body['data'] as Record<string, unknown>).sort()).toEqual([
        'id',
        'status',
      ]);
      for (const secret of [
        'marker-',
        'Dealer Co',
        'pending_company',
        '+998',
        'telegram',
        'internalNotes',
        'auditMetadata',
        'futureCompanyField',
      ]) {
        expect(response.text).not.toContain(secret);
      }
    });
  });
});
