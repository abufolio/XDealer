/**
 * HTTP contract tests for the five dealer moderation actions.
 *
 * The application wiring is real: AdminController, AdminService, AuthGuard,
 * PermissionsGuard, the global validation pipe and the global error filter.
 * Only persistence, audit, clock, token verification and the authorization
 * provider decision are deterministic test doubles. No database is used.
 */

import 'reflect-metadata';

import { Writable } from 'node:stream';

import { Module } from '@nestjs/common';
import { APP_GUARD, NestFactory, Reflector } from '@nestjs/core';

import type { INestApplication } from '@nestjs/common';
import type { DestinationStream } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { configureApplication } from '../app.factory.js';
import { AuditService } from '../audit/audit.service.js';
import { AdminController } from './admin.controller.js';
import { AdminRateLimitGuard } from './admin-rate-limit.guard.js';
import {
  ADMIN_RATE_LIMITER,
  InMemoryAdminRateLimiter,
} from './admin-rate-limiter.js';
import { AdminRepository } from './admin.repository.js';
import { AdminService } from './admin.service.js';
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
import { CompanyStatus, CompanyType } from '../generated/prisma/enums.js';
import { createAppLogger } from '../logging/logger.js';
import { PrismaService } from '../prisma/prisma.service.js';

const NOW = new Date('2026-12-31T12:00:00.000Z');
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);

const MODERATOR_USER = '11111111-1111-4111-8111-111111111111';
const OWNER_USER = '22222222-2222-4222-8222-222222222222';
const SESSION_ID = '33333333-3333-4333-8333-333333333333';
const COMPANY_ID = '44444444-4444-4444-8444-444444444444';
const TOKEN = 'moderator-token';
const JTI = '55555555-5555-4555-8555-555555555555';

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

const state = {
  locked: makeLockedCompany() as LockedCompanyRow | null,
  membership: null as { id: string; status: string } | null,
  updated: null as Record<string, unknown> | null,
};

const tx = { marker: 'admin-http-transaction' };

const fakeAdminRepository = {
  transaction: vi.fn(async (operation: (client: unknown) => Promise<unknown>) => operation(tx)),
  lockCompanyById: vi.fn(async () => (state.locked === null ? null : { ...state.locked })),
  findActiveCompanyMembership: vi.fn(async () => state.membership),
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
        // Synthetic unexpected/sensitive fields that must never reach HTTP.
        phone: '+998901112233',
        telegramUsername: 'marker_telegram_secret',
        telegramId: 'marker-telegram-id-secret',
        internalNotes: 'marker-internal-note-secret',
        auditMetadata: { marker: 'marker-audit-secret' },
      };
      state.updated = updated;
      return updated;
    },
  ),
};

const fakeAudit = {
  record: vi.fn(async (_tx: unknown, _auditInput: Record<string, unknown>) => ({})),
};

const authorization = {
  authorize: vi.fn(),
};

const fakeVerifier: AccessTokenVerifier = {
  verify: vi.fn(async (token: string): Promise<VerifiedAccessTokenClaims | null> => {
    if (token !== TOKEN) {
      return null;
    }
    return {
      sub: MODERATOR_USER,
      sid: SESSION_ID,
      iat: NOW_SECONDS - 60,
      exp: NOW_SECONDS + 300,
      iss: 'xdealer-api',
      aud: 'xdealer-api',
      client_id: 'xdealer-web',
      jti: JTI,
    };
  }),
};

const fakePrisma = {
  userSession: {
    findFirst: vi.fn(async (args: { where?: { id?: string; userId?: string } }) => {
      if (args.where?.id !== SESSION_ID || args.where.userId !== MODERATOR_USER) {
        return null;
      }
      return {
        id: SESSION_ID,
        userId: MODERATOR_USER,
        revokedAt: null,
        expiresAt: new Date(NOW.getTime() + 86_400_000),
        user: { id: MODERATOR_USER, status: 'active', deletedAt: null },
      };
    }),
  },
};

@Module({
  controllers: [AdminController],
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
    { provide: AUTHORIZATION_PROVIDER, useValue: authorization },
    {
      provide: ADMIN_RATE_LIMITER,
      useFactory: (): InMemoryAdminRateLimiter => new InMemoryAdminRateLimiter(() => NOW),
    },
    AdminRateLimitGuard,
    { provide: AdminRepository, useValue: fakeAdminRepository },
    { provide: AuditService, useValue: fakeAudit },
    AdminService,
  ],
})
class AdminHttpTestModule {}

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
  options: { readonly token?: string; readonly body?: unknown } = {},
): Promise<ApiResponse> {
  const headers: Record<string, string> = {};
  if (options.token !== undefined) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(`${base}/api/v1${path}`, {
    method: 'POST',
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

function defaultAuthorization(request: { permission: string; companyId: string | null }) {
  return request.permission === 'dealer:moderate' && request.companyId === null
    ? { allowed: true }
    : { allowed: false };
}

beforeAll(async () => {
  app = await NestFactory.create(AdminHttpTestModule, { logger: false });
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
  state.locked = makeLockedCompany();
  state.membership = null;
  state.updated = null;
  authorization.authorize.mockImplementation(defaultAuthorization);
});

describe('admin moderation HTTP contract', () => {
  it.each(ACTIONS)(
    '$action returns 201 with only the allowlisted id and status and keeps audit details',
    async (testCase) => {
      state.locked = makeLockedCompany({ status: testCase.source });

      const response = await api(`/admin/companies/${COMPANY_ID}/${testCase.action}`, {
        token: TOKEN,
        body: testCase.body,
      });

      expect(response.status).toBe(201);
      expect(Object.keys(response.body)).toEqual(['data']);
      const data = response.body['data'] as Record<string, unknown>;
      expect(Object.keys(data).sort()).toEqual(['id', 'status']);
      expect(data).toEqual({ id: COMPANY_ID, status: testCase.resulting });
      expect(response.text).not.toContain('marker-');
      expect(response.text).not.toContain('Dealer Co');
      expect(response.text).not.toContain('+998');
      expect(fakeAdminRepository.updateCompany).toHaveBeenCalledOnce();
      expect(fakeAudit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorUserId: MODERATOR_USER,
          action: testCase.auditAction,
          entityType: 'Company',
          entityId: COMPANY_ID,
          companyId: COMPANY_ID,
          before: expect.objectContaining({ status: testCase.source }),
          after: expect.objectContaining({ status: testCase.resulting }),
        }),
      );
      // No dealer:read permission is requested by a mutation.
      for (const call of authorization.authorize.mock.calls) {
        const request = call[0] as { permission: string; companyId: string | null };
        expect(request.permission).toBe('dealer:moderate');
        expect(request.companyId).toBeNull();
      }
    },
  );

  it('keeps the suspend reason in the audit row while the HTTP response stays minimal', async () => {
    state.locked = makeLockedCompany({ status: CompanyStatus.verified });

    const response = await api(`/admin/companies/${COMPANY_ID}/suspend`, {
      token: TOKEN,
      body: { reason: 'Compliance review' },
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      data: { id: COMPANY_ID, status: CompanyStatus.suspended },
    });
    const auditInput = fakeAudit.record.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(auditInput['after']).toEqual(expect.objectContaining({ reason: 'Compliance review' }));
    expect(JSON.stringify(response.body)).not.toContain('Compliance review');
  });

  it.each(ACTIONS)('$action returns generic 404 for a non-dealer company', async (testCase) => {
    state.locked = makeLockedCompany({
      type: CompanyType.store,
      status: testCase.source,
      primaryUserId: MODERATOR_USER,
    });
    state.membership = { id: 'member-1', status: 'active' };

    const response = await api(`/admin/companies/${COMPANY_ID}/${testCase.action}`, {
      token: TOKEN,
      body: testCase.body,
    });

    expect(response.status).toBe(404);
    expect(errorCode(response.body)).toBe('RESOURCE_NOT_FOUND');
    expect(response.body).toMatchObject({
      error: { message: 'Resource not found.' },
    });
    expect(response.text).not.toContain('store');
    expect(response.text).not.toContain('Dealer Co');
    expect(fakeAdminRepository.updateCompany).not.toHaveBeenCalled();
    expect(fakeAudit.record).not.toHaveBeenCalled();
  });

  it.each(ACTIONS)('$action returns generic 404 for a missing company', async (testCase) => {
    state.locked = null;

    const response = await api(`/admin/companies/${COMPANY_ID}/${testCase.action}`, {
      token: TOKEN,
      body: testCase.body,
    });

    expect(response.status).toBe(404);
    expect(errorCode(response.body)).toBe('RESOURCE_NOT_FOUND');
    expect(fakeAdminRepository.updateCompany).not.toHaveBeenCalled();
    expect(fakeAudit.record).not.toHaveBeenCalled();
  });

  it.each(ACTIONS)('$action returns generic 404 for a soft-deleted dealer', async (testCase) => {
    state.locked = makeLockedCompany({ status: testCase.source, deletedAt: new Date() });

    const response = await api(`/admin/companies/${COMPANY_ID}/${testCase.action}`, {
      token: TOKEN,
      body: testCase.body,
    });

    expect(response.status).toBe(404);
    expect(errorCode(response.body)).toBe('RESOURCE_NOT_FOUND');
    expect(fakeAdminRepository.updateCompany).not.toHaveBeenCalled();
    expect(fakeAudit.record).not.toHaveBeenCalled();
  });

  it.each(ACTIONS)('$action requires authentication (401)', async (testCase) => {
    const response = await api(`/admin/companies/${COMPANY_ID}/${testCase.action}`, {
      body: testCase.body,
    });

    expect(response.status).toBe(401);
    expect(errorCode(response.body)).toBe('AUTH_INVALID_TOKEN');
    expect(fakeAdminRepository.transaction).not.toHaveBeenCalled();
    expect(fakeAudit.record).not.toHaveBeenCalled();
  });

  it('rejects a malformed bearer token (401)', async () => {
    const response = await api(`/admin/companies/${COMPANY_ID}/approve`, {
      token: 'not-a-valid-token',
      body: {},
    });

    expect(response.status).toBe(401);
    expect(errorCode(response.body)).toBe('AUTH_INVALID_TOKEN');
    expect(fakeAdminRepository.transaction).not.toHaveBeenCalled();
  });

  it.each(ACTIONS)(
    '$action requires platform dealer:moderate (403 without it)',
    async (testCase) => {
      authorization.authorize.mockReturnValue({ allowed: false });

      const response = await api(`/admin/companies/${COMPANY_ID}/${testCase.action}`, {
        token: TOKEN,
        body: testCase.body,
      });

      expect(response.status).toBe(403);
      expect(errorCode(response.body)).toBe('AUTH_FORBIDDEN');
      expect(authorization.authorize).toHaveBeenCalledWith({
        actorUserId: MODERATOR_USER,
        permission: 'dealer:moderate',
        companyId: null,
      });
      expect(fakeAdminRepository.transaction).not.toHaveBeenCalled();
      expect(fakeAudit.record).not.toHaveBeenCalled();
    },
  );

  it('denies a caller with only dealer:read and never checks dealer:read for a mutation', async () => {
    authorization.authorize.mockImplementation((request: { permission: string }) => ({
      allowed: request.permission === 'dealer:read',
    }));

    const response = await api(`/admin/companies/${COMPANY_ID}/approve`, {
      token: TOKEN,
      body: {},
    });

    expect(response.status).toBe(403);
    expect(errorCode(response.body)).toBe('AUTH_FORBIDDEN');
    expect(authorization.authorize).not.toHaveBeenCalledWith(
      expect.objectContaining({ permission: 'dealer:read' }),
    );
    expect(fakeAdminRepository.transaction).not.toHaveBeenCalled();
  });

  it('does not accept a company-scoped membership as platform permission', async () => {
    state.membership = { id: 'member-1', status: 'active' };
    authorization.authorize.mockImplementation((request: { companyId: string | null }) => ({
      allowed: request.companyId === COMPANY_ID,
    }));

    const response = await api(`/admin/companies/${COMPANY_ID}/approve`, {
      token: TOKEN,
      body: {},
    });

    expect(response.status).toBe(403);
    expect(errorCode(response.body)).toBe('AUTH_FORBIDDEN');
    expect(authorization.authorize).toHaveBeenCalledWith(
      expect.objectContaining({ companyId: null }),
    );
    expect(fakeAdminRepository.transaction).not.toHaveBeenCalled();
  });

  it.each(ACTIONS)('$action rejects an invalid source status with 409 CONFLICT', async (testCase) => {
    state.locked = makeLockedCompany({ status: testCase.invalidSource });

    const response = await api(`/admin/companies/${COMPANY_ID}/${testCase.action}`, {
      token: TOKEN,
      body: testCase.body,
    });

    expect(response.status).toBe(409);
    expect(errorCode(response.body)).toBe('CONFLICT');
    expect(fakeAdminRepository.updateCompany).not.toHaveBeenCalled();
    expect(fakeAudit.record).not.toHaveBeenCalled();
  });

  it.each(ACTIONS)('$action denies self-moderation with 403 AUTH_FORBIDDEN', async (testCase) => {
    state.locked = makeLockedCompany({
      status: testCase.source,
      primaryUserId: MODERATOR_USER,
    });

    const response = await api(`/admin/companies/${COMPANY_ID}/${testCase.action}`, {
      token: TOKEN,
      body: testCase.body,
    });

    expect(response.status).toBe(403);
    expect(errorCode(response.body)).toBe('AUTH_FORBIDDEN');
    expect(fakeAdminRepository.updateCompany).not.toHaveBeenCalled();
    expect(fakeAudit.record).not.toHaveBeenCalled();
  });

  it.each(ACTIONS)(
    '$action denies an active company member with 403 AUTH_FORBIDDEN',
    async (testCase) => {
      state.locked = makeLockedCompany({ status: testCase.source });
      state.membership = { id: 'member-1', status: 'active' };

      const response = await api(`/admin/companies/${COMPANY_ID}/${testCase.action}`, {
        token: TOKEN,
        body: testCase.body,
      });

      expect(response.status).toBe(403);
      expect(errorCode(response.body)).toBe('AUTH_FORBIDDEN');
      expect(fakeAdminRepository.updateCompany).not.toHaveBeenCalled();
      expect(fakeAudit.record).not.toHaveBeenCalled();
    },
  );

  it('rejects an invalid company UUID with 400', async () => {
    const response = await api('/admin/companies/not-a-uuid/approve', {
      token: TOKEN,
      body: {},
    });

    expect(response.status).toBe(400);
    expect(typeof errorCode(response.body)).toBe('string');
    expect(response.body).toMatchObject({ error: { requestId: expect.any(String) } });
    expect(fakeAdminRepository.transaction).not.toHaveBeenCalled();
  });

  it.each(['reject', 'suspend'])('requires a reason for $action (400)', async (action) => {
    state.locked = makeLockedCompany({
      status: action === 'reject' ? CompanyStatus.pending : CompanyStatus.verified,
    });

    const response = await api(`/admin/companies/${COMPANY_ID}/${action}`, {
      token: TOKEN,
      body: {},
    });

    expect(response.status).toBe(400);
    expect(errorCode(response.body)).toBe('VALIDATION_FAILED');
    expect(fakeAdminRepository.transaction).not.toHaveBeenCalled();
    expect(fakeAdminRepository.updateCompany).not.toHaveBeenCalled();
    expect(fakeAudit.record).not.toHaveBeenCalled();
  });

  it('accepts approve with no request body (optional reason)', async () => {
    state.locked = makeLockedCompany({ status: CompanyStatus.pending });

    const response = await api(`/admin/companies/${COMPANY_ID}/approve`, { token: TOKEN });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      data: { id: COMPANY_ID, status: CompanyStatus.verified },
    });
  });
});
