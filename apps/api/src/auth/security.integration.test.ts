import 'reflect-metadata';

import { Writable } from 'node:stream';

import {
  Body,
  Controller,
  Inject,
  Module,
  Post,
} from '@nestjs/common';
import { APP_GUARD, NestFactory, Reflector } from '@nestjs/core';
import { IsUUID } from 'class-validator';
import type { INestApplication } from '@nestjs/common';
import type { DestinationStream } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { configureApplication } from '../app.factory.js';
import { AdminMembershipGrantCleanup } from '../admin/admin.membership-grant-cleanup.js';
import { AdminRepository } from '../admin/admin.repository.js';
import { AdminService } from '../admin/admin.service.js';
import { AuditService } from '../audit/audit.service.js';
import { CurrentAuth } from '../common/auth-context.js';
import type { AuthContext } from '../common/auth-context.js';
import { AUTHORIZATION_PROVIDER } from '../common/authorization.js';
import { CLOCK } from '../common/clock.js';
import { COMPANY_LOGO_POLICY } from '../common/company-logo-url.js';
import { RequirePermission } from '../common/permissions.decorator.js';
import { AuthorizationResolutionService } from '../companies/authorization-resolution.service.js';
import { CompaniesController } from '../companies/companies.controller.js';
import { CompaniesRepository } from '../companies/companies.repository.js';
import { CompaniesService } from '../companies/companies.service.js';
import { CompanyMembersController } from '../company-members/company-members.controller.js';
import { CompanyMembersRepository } from '../company-members/company-members.repository.js';
import { CompanyMembersService } from '../company-members/company-members.service.js';
import { loadConfig } from '../config/env.js';
import { createAppLogger } from '../logging/logger.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ACCESS_TOKEN_VERIFIER,
  type AccessTokenVerifier,
  type VerifiedAccessTokenClaims,
} from './access-token-verifier.js';
import { AuthGuard } from './auth.guard.js';
import { AuthRepository } from './auth.repository.js';
import { PermissionsGuard } from './permissions.guard.js';
import { PersistedAuthorizationProvider } from './persisted-authorization.provider.js';

const NOW = new Date('2026-12-21T12:00:00.000Z');
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);
const FUTURE = new Date(NOW.getTime() + 3_600_000);
const PAST = new Date(NOW.getTime() - 1_000);
const SESSION_FUTURE = new Date(NOW.getTime() + 86_400_000);

const ALICE = '11111111-1111-4111-8111-111111111111';
const BOB = '22222222-2222-4222-8222-222222222222';
const CAROL = '33333333-3333-4333-8333-333333333333';
const ADMIN_USER = '44444444-4444-4444-8444-444444444444';
const MODERATOR_USER = '55555555-5555-4555-8555-555555555555';
const TARGET_USER = '66666666-6666-4666-8666-666666666666';

const COMPANY_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const COMPANY_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const SESSION_ALICE = 'a0000000-0000-4000-8000-000000000001';
const SESSION_BOB = 'a0000000-0000-4000-8000-000000000002';
const SESSION_CAROL = 'a0000000-0000-4000-8000-000000000003';
const SESSION_ADMIN = 'a0000000-0000-4000-8000-000000000004';
const SESSION_MODERATOR = 'a0000000-0000-4000-8000-000000000005';

const ROLE_OWNER_ID = 'c0000000-0000-4000-8000-000000000001';
const ROLE_MANAGER_ID = 'c0000000-0000-4000-8000-000000000002';
const PLATFORM_ROLE_ID = 'c0000000-0000-4000-8000-000000000003';

const ENV: Record<string, string> = {
  NODE_ENV: 'development',
  PORT: '4000',
  API_BASE_URL: 'http://localhost:4000',
  WEB_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
};

interface UserRecord {
  readonly id: string;
  readonly status: string;
  readonly deletedAt: Date | null;
}

interface SessionRecord {
  readonly id: string;
  readonly userId: string;
  revokedAt: Date | null;
  expiresAt: Date;
}

interface RoleRecord {
  readonly scope: 'platform' | 'company';
  readonly codes: string[];
}

interface MembershipRecord {
  readonly companyId: string;
  readonly userId: string;
  status: 'active' | 'removed';
  readonly role: RoleRecord;
}

interface RoleAssignmentRecord {
  readonly userId: string;
  revokedAt: Date | null;
  readonly role: RoleRecord;
}

interface GrantRecord {
  readonly userId: string;
  readonly companyId: string | null;
  revokedAt: Date | null;
  expiresAt: Date;
  readonly code: string;
}

interface CompanyRecord {
  readonly id: string;
  readonly type: string;
  readonly name: string;
  readonly primaryUserId: string;
  readonly deletedAt: Date | null;
  readonly [key: string]: unknown;
}

interface State {
  readonly users: Map<string, UserRecord>;
  readonly sessions: Map<string, SessionRecord>;
  readonly companies: Map<string, CompanyRecord>;
  readonly memberships: MembershipRecord[];
  readonly roleAssignments: RoleAssignmentRecord[];
  readonly grants: GrantRecord[];
  readonly tokens: Map<string, VerifiedAccessTokenClaims>;
  readonly audit: { readonly tx: unknown; readonly input: unknown }[];
  readonly createdMembers: Record<string, unknown>[];
  readonly createdRoles: Record<string, unknown>[];
}

const state: State = {
  users: new Map(),
  sessions: new Map(),
  companies: new Map(),
  memberships: [],
  roleAssignments: [],
  grants: [],
  tokens: new Map(),
  audit: [],
  createdMembers: [],
  createdRoles: [],
};

function companyRecord(
  id: string,
  name: string,
  primaryUserId: string,
): CompanyRecord {
  return {
    id,
    type: 'dealer',
    name,
    stir: '123456789',
    legalAddress: null,
    regionId: null,
    districtId: null,
    logoUrl: null,
    description: null,
    status: 'pending',
    verifiedAt: null,
    verifiedBy: null,
    suspendedAt: null,
    suspendedReason: null,
    primaryUserId,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
  };
}

function issueToken(
  token: string,
  userId: string,
  sessionId: string,
  expOffsetSeconds = 300,
): string {
  state.tokens.set(token, {
    sub: userId,
    sid: sessionId,
    iat: NOW_SECONDS - 60,
    exp: NOW_SECONDS + expOffsetSeconds,
    iss: 'xdealer-api',
    aud: 'xdealer-api',
    client_id: 'xdealer-web',
    jti: '99999999-9999-4999-8999-999999999999',
  });
  return token;
}

function seedState(): void {
  state.users.clear();
  state.sessions.clear();
  state.companies.clear();
  state.memberships.length = 0;
  state.roleAssignments.length = 0;
  state.grants.length = 0;
  state.tokens.clear();
  state.audit.length = 0;
  state.createdMembers.length = 0;
  state.createdRoles.length = 0;

  for (const id of [ALICE, BOB, CAROL, ADMIN_USER, MODERATOR_USER, TARGET_USER]) {
    state.users.set(id, { id, status: 'active', deletedAt: null });
  }
  for (const [sessionId, userId] of [
    [SESSION_ALICE, ALICE],
    [SESSION_BOB, BOB],
    [SESSION_CAROL, CAROL],
    [SESSION_ADMIN, ADMIN_USER],
    [SESSION_MODERATOR, MODERATOR_USER],
  ] as const) {
    state.sessions.set(sessionId, {
      id: sessionId,
      userId,
      revokedAt: null,
      expiresAt: SESSION_FUTURE,
    });
  }

  state.companies.set(COMPANY_A, companyRecord(COMPANY_A, 'Dealer A', ALICE));
  state.companies.set(COMPANY_B, companyRecord(COMPANY_B, 'Dealer B', BOB));

  state.memberships.push(
    {
      companyId: COMPANY_A,
      userId: ALICE,
      status: 'active',
      role: { scope: 'company', codes: ['dealer:update', 'dealer:staff_manage'] },
    },
    {
      companyId: COMPANY_B,
      userId: BOB,
      status: 'active',
      role: { scope: 'company', codes: ['dealer:update', 'dealer:staff_manage'] },
    },
    {
      companyId: COMPANY_A,
      userId: CAROL,
      status: 'active',
      role: { scope: 'company', codes: ['dealer:update'] },
    },
  );

  state.roleAssignments.push(
    {
      userId: ADMIN_USER,
      revokedAt: null,
      role: { scope: 'platform', codes: ['role:manage'] },
    },
    {
      userId: MODERATOR_USER,
      revokedAt: null,
      role: { scope: 'platform', codes: ['dealer:moderate'] },
    },
  );

  issueToken('alice-token', ALICE, SESSION_ALICE);
  issueToken('bob-token', BOB, SESSION_BOB);
  issueToken('carol-token', CAROL, SESSION_CAROL);
  issueToken('admin-token', ADMIN_USER, SESSION_ADMIN);
  issueToken('moderator-token', MODERATOR_USER, SESSION_MODERATOR);
}

function toRoleSelect(role: RoleRecord) {
  return {
    scope: role.scope,
    rolePermissions: role.codes.map((code) => ({ permission: { code } })),
  };
}

const fakePrisma = {
  user: {
    findFirst: vi.fn(async (args: { where?: { id?: string; status?: string; deletedAt?: Date | null } }) => {
      const where = args.where;
      if (where?.id === undefined) {
        return null;
      }
      const user = state.users.get(where.id);
      if (user === undefined) {
        return null;
      }
      if (where.status !== undefined && user.status !== where.status) {
        return null;
      }
      if (where.deletedAt === null && user.deletedAt !== null) {
        return null;
      }
      return { id: user.id, status: user.status, deletedAt: user.deletedAt };
    }),
  },
  userSession: {
    findFirst: vi.fn(async (args: { where?: { id?: string; userId?: string } }) => {
      const id = args.where?.id;
      const userId = args.where?.userId;
      if (id === undefined || userId === undefined) {
        return null;
      }
      const session = state.sessions.get(id);
      if (session === undefined || session.userId !== userId) {
        return null;
      }
      const user = state.users.get(userId);
      if (user === undefined) {
        return null;
      }
      return {
        id: session.id,
        userId: session.userId,
        revokedAt: session.revokedAt,
        expiresAt: session.expiresAt,
        user: { id: user.id, status: user.status, deletedAt: user.deletedAt },
      };
    }),
  },
  companyMember: {
    findFirst: vi.fn(
      async (args: {
        where?: { companyId?: string; userId?: string; status?: string };
      }) => {
        const where = args.where;
        if (where === undefined) {
          return null;
        }
        const membership = state.memberships.find(
          (row) =>
            row.companyId === where.companyId &&
            row.userId === where.userId &&
            (where.status === undefined || row.status === where.status),
        );
        if (membership === undefined) {
          return null;
        }
        return {
          id: `member-${membership.companyId}-${membership.userId}`,
          companyId: membership.companyId,
          userId: membership.userId,
          status: membership.status,
          role: toRoleSelect(membership.role),
        };
      },
    ),
  },
  userRole: {
    findMany: vi.fn(
      async (args: {
        where?: { userId?: string; revokedAt?: Date | null; role?: { scope?: string } };
      }) => {
        const where = args.where;
        return state.roleAssignments
          .filter((assignment) => {
            if (where?.userId !== undefined && assignment.userId !== where.userId) {
              return false;
            }
            if (where?.revokedAt === null && assignment.revokedAt !== null) {
              return false;
            }
            if (
              where?.role?.scope !== undefined &&
              assignment.role.scope !== where.role.scope
            ) {
              return false;
            }
            return true;
          })
          .map((assignment) => ({
            userId: assignment.userId,
            revokedAt: assignment.revokedAt,
            role: toRoleSelect(assignment.role),
          }));
      },
    ),
  },
  userPermission: {
    findMany: vi.fn(
      async (args: {
        where?: {
          userId?: string;
          revokedAt?: Date | null;
          companyId?: string | null;
          OR?: readonly { companyId?: string | null }[];
        };
      }) => {
        const where = args.where;
        return state.grants
          .filter((grant) => {
            if (where?.userId !== undefined && grant.userId !== where.userId) {
              return false;
            }
            if (where?.revokedAt === null && grant.revokedAt !== null) {
              return false;
            }
            if (where?.companyId !== undefined && grant.companyId !== where.companyId) {
              return false;
            }
            if (
              Array.isArray(where?.OR) &&
              !where.OR.some((clause) => grant.companyId === clause.companyId)
            ) {
              return false;
            }
            return true;
          })
          .map((grant) => ({
            companyId: grant.companyId,
            expiresAt: grant.expiresAt,
            revokedAt: grant.revokedAt,
            permission: { code: grant.code },
          }));
      },
    ),
  },
};

const verifyToken = vi.fn(async (token: string) => state.tokens.get(token) ?? null);
const fakeVerifier: AccessTokenVerifier = { verify: verifyToken };

function canAccessCompany(userId: string, companyId: string): boolean {
  const company = state.companies.get(companyId);
  if (company === undefined || company.deletedAt !== null) {
    return false;
  }
  return (
    company.primaryUserId === userId ||
    state.memberships.some(
      (membership) =>
        membership.companyId === companyId &&
        membership.userId === userId &&
        membership.status === 'active',
    )
  );
}

const fakeCompaniesRepository = {
  findByIdForUser: vi.fn(async (userId: string, id: string) =>
    canAccessCompany(userId, id) ? state.companies.get(id) ?? null : null,
  ),
  findPageForUser: vi.fn(async (userId: string, params: { skip: number; take: number }) => {
    const items = [...state.companies.values()].filter((company) =>
      canAccessCompany(userId, company.id),
    );
    return {
      items: items.slice(params.skip, params.skip + params.take),
      total: items.length,
    };
  }),
  create: vi.fn(async (data: Record<string, unknown>) => {
    const record = {
      ...companyRecord(
        String(data['id']),
        String(data['name']),
        String(data['primaryUserId']),
      ),
      ...data,
    } as CompanyRecord;
    state.companies.set(record.id, record);
    return record;
  }),
  transaction: vi.fn(async (operation: (tx: unknown) => Promise<unknown>) => operation(undefined)),
  updateForUser: vi.fn(
    async (userId: string, id: string, data: Record<string, unknown>) => {
      if (!canAccessCompany(userId, id)) {
        return null;
      }
      const current = state.companies.get(id);
      if (current === undefined) {
        return null;
      }
      const updated = { ...current, ...data };
      state.companies.set(id, updated);
      return updated;
    },
  ),
};

const fakeMembersRepository = {
  findRoleById: vi.fn(async (id: string) =>
    id === ROLE_OWNER_ID || id === ROLE_MANAGER_ID
      ? { id, code: 'dealer_role', name: 'Dealer Role', scope: 'company' }
      : null,
  ),
  findRoleByCode: vi.fn(async (code: string) => ({
    id: code === 'store' ? ROLE_MANAGER_ID : ROLE_OWNER_ID,
    code,
    name: code,
    scope: 'company',
  })),
  create: vi.fn(async (data: Record<string, unknown>) => {
    state.createdMembers.push(data);
    return { ...data };
  }),
  findMembership: vi.fn(async () => null),
  findPageForCompany: vi.fn(),
  transaction: vi.fn(),
  markMembershipRemoved: vi.fn(),
};

const fakeCleanup = { revokeCompanyScopedGrants: vi.fn() };

const adminTransaction = { marker: 'admin-transaction' };
const fakeAdminRepository = {
  transaction: vi.fn(async (operation: (tx: unknown) => Promise<unknown>) =>
    operation(adminTransaction),
  ),
  findRoleById: vi.fn(async (_tx: unknown, id: string) =>
    id === PLATFORM_ROLE_ID
      ? { id, code: 'super_admin', name: 'Super Admin', scope: 'platform' }
      : null,
  ),
  findUserById: vi.fn(async (_tx: unknown, id: string) => ({
    id,
    status: 'active',
    deletedAt: null,
  })),
  lockActivePlatformRole: vi.fn(async () => null),
  createUserRole: vi.fn(async (_tx: unknown, data: Record<string, unknown>) => {
    state.createdRoles.push(data);
    return { ...data, createdAt: NOW };
  }),
  updateUserRole: vi.fn(),
  findPermissionById: vi.fn(),
  findUserPermissionById: vi.fn(),
  lockMembership: vi.fn(),
  lockActiveUserPermissionForTuple: vi.fn(),
  lockActiveUserPermissionById: vi.fn(),
  currentDatabaseTime: vi.fn(),
  findActiveCompanyScopedGrantIds: vi.fn(),
  lockUserPermissionById: vi.fn(),
  createUserPermission: vi.fn(),
  updateUserPermission: vi.fn(),
};

const fakeAuditService = {
  record: vi.fn(async (tx: unknown, input: unknown) => {
    state.audit.push({ tx, input });
    return {};
  }),
};

class GrantPlatformRoleBody {
  @IsUUID()
  userId!: string;

  @IsUUID()
  roleId!: string;
}

@Controller('test-admin')
class TestAdminController {
  constructor(@Inject(AdminService) private readonly admin: AdminService) {}

  @RequirePermission('role:manage', { scope: 'platform' })
  @Post('platform-roles')
  async grant(
    @CurrentAuth() auth: AuthContext,
    @Body() body: GrantPlatformRoleBody,
  ): Promise<{ data: unknown }> {
    return {
      data: await this.admin.grantPlatformRole(auth.userId, {
        userId: body.userId,
        roleId: body.roleId,
      }),
    };
  }
}

@Module({
  controllers: [CompaniesController, CompanyMembersController, TestAdminController],
  providers: [
    { provide: PrismaService, useValue: fakePrisma },
    { provide: CLOCK, useValue: () => NOW },
    {
      provide: COMPANY_LOGO_POLICY,
      useValue: { allowedHosts: ['cdn.example.test'], isProduction: false },
    },
    { provide: ACCESS_TOKEN_VERIFIER, useValue: fakeVerifier },
    { provide: Reflector, useValue: new Reflector() },
    AuthRepository,
    AuthorizationResolutionService,
    PersistedAuthorizationProvider,
    { provide: AUTHORIZATION_PROVIDER, useExisting: PersistedAuthorizationProvider },
    AuthGuard,
    { provide: APP_GUARD, useExisting: AuthGuard },
    PermissionsGuard,
    { provide: APP_GUARD, useExisting: PermissionsGuard },
    { provide: CompaniesRepository, useValue: fakeCompaniesRepository },
    CompaniesService,
    { provide: CompanyMembersRepository, useValue: fakeMembersRepository },
    { provide: AdminMembershipGrantCleanup, useValue: fakeCleanup },
    CompanyMembersService,
    { provide: AdminRepository, useValue: fakeAdminRepository },
    { provide: AuditService, useValue: fakeAuditService },
    AdminService,
  ],
})
class SecurityIntegrationTestModule {}

interface ApiResponse {
  readonly status: number;
  readonly body: Record<string, unknown>;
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
    method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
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
  return { status: response.status, body };
}

function errorCode(body: Record<string, unknown>): string | undefined {
  const error = body['error'];
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const code = (error as Record<string, unknown>)['code'];
  return typeof code === 'string' ? code : undefined;
}

function memberBody(userId = TARGET_USER, roleId = ROLE_MANAGER_ID) {
  return { userId, roleId };
}

function adminBody() {
  return { userId: TARGET_USER, roleId: PLATFORM_ROLE_ID };
}

beforeAll(async () => {
  app = await NestFactory.create(SecurityIntegrationTestModule, { logger: false });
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

describe('authentication integration', () => {
  it('returns 401 for an unauthenticated protected request and ignores spoofed identity headers', async () => {
    const response = await api(`/companies/${COMPANY_A}`, {
      headers: {
        'X-User-Id': ALICE,
        'X-Session-Id': SESSION_ALICE,
        'X-Company-Id': COMPANY_A,
        'X-Role': 'super_admin',
      },
    });

    expect(response.status).toBe(401);
    expect(errorCode(response.body)).toBe('AUTH_INVALID_TOKEN');
  });

  it('returns 401 for a malformed Authorization header', async () => {
    const response = await api(`/companies/${COMPANY_A}`, {
      headers: { Authorization: 'Basic dXNlcjpwYXNz' },
    });

    expect(response.status).toBe(401);
    expect(errorCode(response.body)).toBe('AUTH_INVALID_TOKEN');
    expect(verifyToken).not.toHaveBeenCalled();
  });

  it('returns 401 when the authenticated user has no session row or token is expired', async () => {
    state.sessions.delete(SESSION_ALICE);
    const noSession = await api(`/companies/${COMPANY_A}`, { token: 'alice-token' });
    expect(noSession.status).toBe(401);
    expect(errorCode(noSession.body)).toBe('AUTH_INVALID_TOKEN');

    seedState();
    issueToken('expired-token', ALICE, SESSION_ALICE, -120);
    const expired = await api(`/companies/${COMPANY_A}`, { token: 'expired-token' });
    expect(expired.status).toBe(401);
    expect(errorCode(expired.body)).toBe('AUTH_INVALID_TOKEN');
  });

  it('returns 401 for a revoked or expired persisted session', async () => {
    const aliceSession = state.sessions.get(SESSION_ALICE);
    if (aliceSession !== undefined) {
      aliceSession.revokedAt = NOW;
    }
    const revoked = await api(`/companies/${COMPANY_A}`, { token: 'alice-token' });
    expect(revoked.status).toBe(401);
    expect(errorCode(revoked.body)).toBe('AUTH_INVALID_TOKEN');

    seedState();
    const activeSession = state.sessions.get(SESSION_ALICE);
    if (activeSession !== undefined) {
      activeSession.expiresAt = NOW;
    }
    const expired = await api(`/companies/${COMPANY_A}`, { token: 'alice-token' });
    expect(expired.status).toBe(401);
    expect(errorCode(expired.body)).toBe('AUTH_INVALID_TOKEN');
  });

  it('returns 401 for a revoked session before an authorized member operation', async () => {
    const aliceSession = state.sessions.get(SESSION_ALICE);
    if (aliceSession !== undefined) {
      aliceSession.revokedAt = NOW;
    }

    const response = await api(`/companies/${COMPANY_A}/members`, {
      token: 'alice-token',
      body: memberBody(),
    });

    expect(response.status).toBe(401);
    expect(state.createdMembers).toHaveLength(0);
  });
});

describe('CompaniesModule integration', () => {
  it('allows an authenticated company owner and keeps another tenant invisible (404)', async () => {
    const own = await api(`/companies/${COMPANY_A}`, { token: 'alice-token' });
    expect(own.status).toBe(200);
    expect((own.body['data'] as Record<string, unknown>)['id']).toBe(COMPANY_A);

    const foreign = await api(`/companies/${COMPANY_A}`, { token: 'bob-token' });
    expect(foreign.status).toBe(404);
    expect(errorCode(foreign.body)).toBe('RESOURCE_NOT_FOUND');
  });

  it('scopes company listing to the authenticated user tenant', async () => {
    const response = await api('/companies', { token: 'alice-token' });

    expect(response.status).toBe(200);
    const data = response.body['data'];
    expect(Array.isArray(data)).toBe(true);
    const ids = (data as Record<string, unknown>[]).map((item) => item['id']);
    expect(ids).toContain(COMPANY_A);
    expect(ids).not.toContain(COMPANY_B);
  });

  it('enforces the company logo URL policy through the HTTP contract on create and update', async () => {
    const created = await api('/companies', {
      token: 'alice-token',
      body: {
        type: 'store',
        name: 'Logo Store',
        logoUrl: 'https://CDN.Example.Test/logo.png',
      },
    });
    expect(created.status).toBe(201);
    const company = created.body['data'] as Record<string, unknown>;
    expect(company['logoUrl']).toBe('https://cdn.example.test/logo.png');
    const companyId = company['id'] as string;

    const rejectedCreate = await api('/companies', {
      token: 'alice-token',
      body: {
        type: 'store',
        name: 'Unsafe Store',
        logoUrl: 'javascript:alert(1)',
      },
    });
    expect(rejectedCreate.status).toBe(400);
    expect(errorCode(rejectedCreate.body)).toBe('VALIDATION_FAILED');
    expect(JSON.stringify(rejectedCreate.body)).not.toContain('javascript:');

    const rejectedUpdate = await api(`/companies/${companyId}`, {
      method: 'PATCH',
      token: 'alice-token',
      body: { name: 'Should Not Change', logoUrl: 'https://unknown.example.test/x.png' },
    });
    expect(rejectedUpdate.status).toBe(400);
    expect(errorCode(rejectedUpdate.body)).toBe('VALIDATION_FAILED');
    expect(JSON.stringify(rejectedUpdate.body)).not.toContain('unknown.example.test');
    const unchanged = await api(`/companies/${companyId}`, { token: 'alice-token' });
    expect((unchanged.body['data'] as Record<string, unknown>)['name']).toBe('Logo Store');

    const cleared = await api(`/companies/${companyId}`, {
      method: 'PATCH',
      token: 'alice-token',
      body: { logoUrl: null },
    });
    expect(cleared.status).toBe(200);
    expect((cleared.body['data'] as Record<string, unknown>)['logoUrl']).toBeNull();
  });
});

describe('CompanyMembersModule integration', () => {
  it('returns 401 without credentials and 403 when authenticated without dealer:staff_manage', async () => {
    const unauthenticated = await api(`/companies/${COMPANY_A}/members`, {
      body: memberBody(),
    });
    expect(unauthenticated.status).toBe(401);

    const forbidden = await api(`/companies/${COMPANY_A}/members`, {
      token: 'carol-token',
      body: memberBody(),
    });
    expect(forbidden.status).toBe(403);
    expect(errorCode(forbidden.body)).toBe('AUTH_FORBIDDEN');
    expect(state.createdMembers).toHaveLength(0);
  });

  it('allows an active company member with dealer:staff_manage to add a member', async () => {
    const response = await api(`/companies/${COMPANY_A}/members`, {
      token: 'alice-token',
      body: memberBody(),
    });

    expect(response.status).toBe(201);
    expect(state.createdMembers).toHaveLength(1);
    expect(state.createdMembers[0]).toMatchObject({
      companyId: COMPANY_A,
      userId: TARGET_USER,
      roleId: ROLE_MANAGER_ID,
      invitedBy: ALICE,
    });
  });

  it('does not let a company A member authorize company B operations', async () => {
    const bobToA = await api(`/companies/${COMPANY_A}/members`, {
      token: 'bob-token',
      body: memberBody(),
    });
    expect(bobToA.status).toBe(403);
    expect(errorCode(bobToA.body)).toBe('AUTH_FORBIDDEN');

    const aliceToB = await api(`/companies/${COMPANY_B}/members`, {
      token: 'alice-token',
      body: memberBody(),
    });
    expect(aliceToB.status).toBe(403);
    expect(errorCode(aliceToB.body)).toBe('AUTH_FORBIDDEN');
    expect(state.createdMembers).toHaveLength(0);
  });

  it('allows an active, unexpired company-scoped grant and denies expired or revoked grants', async () => {
    state.grants.push({
      userId: CAROL,
      companyId: COMPANY_A,
      revokedAt: null,
      expiresAt: FUTURE,
      code: 'dealer:staff_manage',
    });
    const allowed = await api(`/companies/${COMPANY_A}/members`, {
      token: 'carol-token',
      body: memberBody(),
    });
    expect(allowed.status).toBe(201);
    expect(state.createdMembers).toHaveLength(1);

    seedState();
    state.grants.push({
      userId: CAROL,
      companyId: COMPANY_A,
      revokedAt: null,
      expiresAt: PAST,
      code: 'dealer:staff_manage',
    });
    const expired = await api(`/companies/${COMPANY_A}/members`, {
      token: 'carol-token',
      body: memberBody(),
    });
    expect(expired.status).toBe(403);
    expect(errorCode(expired.body)).toBe('AUTH_FORBIDDEN');

    seedState();
    state.grants.push({
      userId: CAROL,
      companyId: COMPANY_A,
      revokedAt: NOW,
      expiresAt: FUTURE,
      code: 'dealer:staff_manage',
    });
    const revoked = await api(`/companies/${COMPANY_A}/members`, {
      token: 'carol-token',
      body: memberBody(),
    });
    expect(revoked.status).toBe(403);
    expect(errorCode(revoked.body)).toBe('AUTH_FORBIDDEN');
  });

  it('denies a company-scoped grant from another company and platform roles on a company route', async () => {
    state.grants.push({
      userId: CAROL,
      companyId: COMPANY_B,
      revokedAt: null,
      expiresAt: FUTURE,
      code: 'dealer:staff_manage',
    });
    const foreignGrant = await api(`/companies/${COMPANY_A}/members`, {
      token: 'carol-token',
      body: memberBody(),
    });
    expect(foreignGrant.status).toBe(403);

    seedState();
    const carolMembership = state.memberships.find((row) => row.userId === CAROL);
    if (carolMembership !== undefined) {
      carolMembership.role.codes.length = 0;
    }
    state.roleAssignments.push({
      userId: CAROL,
      revokedAt: null,
      role: { scope: 'platform', codes: ['dealer:staff_manage'] },
    });
    const platformRole = await api(`/companies/${COMPANY_A}/members`, {
      token: 'carol-token',
      body: memberBody(),
    });
    expect(platformRole.status).toBe(403);
    expect(state.createdMembers).toHaveLength(0);
  });

  it('allows an unexpired global individual grant only while membership is active', async () => {
    state.grants.push({
      userId: CAROL,
      companyId: null,
      revokedAt: null,
      expiresAt: FUTURE,
      code: 'dealer:staff_manage',
    });
    const allowed = await api(`/companies/${COMPANY_A}/members`, {
      token: 'carol-token',
      body: memberBody(),
    });
    expect(allowed.status).toBe(201);

    seedState();
    state.grants.push({
      userId: CAROL,
      companyId: COMPANY_A,
      revokedAt: null,
      expiresAt: FUTURE,
      code: 'dealer:staff_manage',
    });
    const membership = state.memberships.find((row) => row.userId === CAROL);
    if (membership !== undefined) {
      membership.status = 'removed';
    }
    const inactive = await api(`/companies/${COMPANY_A}/members`, {
      token: 'carol-token',
      body: memberBody(),
    });
    expect(inactive.status).toBe(403);
    expect(errorCode(inactive.body)).toBe('AUTH_FORBIDDEN');
    expect(state.createdMembers).toHaveLength(0);
  });

  it('denies with 403 when the authorization provider fails', async () => {
    fakePrisma.user.findFirst.mockRejectedValueOnce(new Error('authorization storage failure'));

    const response = await api(`/companies/${COMPANY_A}/members`, {
      token: 'alice-token',
      body: memberBody(),
    });

    expect(response.status).toBe(403);
    expect(errorCode(response.body)).toBe('AUTH_FORBIDDEN');
    expect(state.createdMembers).toHaveLength(0);
  });
});

describe('AdminModule integration', () => {
  it('requires authentication and denies an authenticated user without platform role:manage', async () => {
    const unauthenticated = await api('/test-admin/platform-roles', {
      body: adminBody(),
    });
    expect(unauthenticated.status).toBe(401);

    const moderator = await api('/test-admin/platform-roles', {
      token: 'moderator-token',
      body: adminBody(),
    });
    expect(moderator.status).toBe(403);
    expect(errorCode(moderator.body)).toBe('AUTH_FORBIDDEN');
    expect(state.createdRoles).toHaveLength(0);
  });

  it('keeps platform and company permissions distinct (company role cannot manage platform grants)', async () => {
    const carolMembership = state.memberships.find((row) => row.userId === CAROL);
    if (carolMembership !== undefined) {
      carolMembership.role.codes.push('role:manage');
    }

    const response = await api('/test-admin/platform-roles', {
      token: 'carol-token',
      body: adminBody(),
    });

    expect(response.status).toBe(403);
    expect(errorCode(response.body)).toBe('AUTH_FORBIDDEN');
    expect(state.createdRoles).toHaveLength(0);
  });

  it('allows a platform role holding role:manage and audits through the transaction contract', async () => {
    const response = await api('/test-admin/platform-roles', {
      token: 'admin-token',
      body: adminBody(),
    });

    expect(response.status).toBe(201);
    expect(state.createdRoles).toHaveLength(1);
    expect(state.audit).toHaveLength(1);
    expect(state.audit[0]?.tx).toBe(adminTransaction);
    expect(fakeAuditService.record).toHaveBeenCalledWith(
      adminTransaction,
      expect.objectContaining({
        actorUserId: ADMIN_USER,
        entityType: 'UserRole',
      }),
    );
  });

  it('denies a revoked platform role and expired individual grants', async () => {
    const adminAssignment = state.roleAssignments.find(
      (assignment) => assignment.userId === ADMIN_USER,
    );
    if (adminAssignment !== undefined) {
      adminAssignment.revokedAt = NOW;
    }
    const revokedRole = await api('/test-admin/platform-roles', {
      token: 'admin-token',
      body: adminBody(),
    });
    expect(revokedRole.status).toBe(403);

    seedState();
    state.grants.push({
      userId: MODERATOR_USER,
      companyId: null,
      revokedAt: null,
      expiresAt: PAST,
      code: 'role:manage',
    });
    const expiredGrant = await api('/test-admin/platform-roles', {
      token: 'moderator-token',
      body: adminBody(),
    });
    expect(expiredGrant.status).toBe(403);
    expect(state.createdRoles).toHaveLength(0);

    seedState();
    state.grants.push({
      userId: MODERATOR_USER,
      companyId: null,
      revokedAt: null,
      expiresAt: FUTURE,
      code: 'role:manage',
    });
    const activeGrant = await api('/test-admin/platform-roles', {
      token: 'moderator-token',
      body: adminBody(),
    });
    expect(activeGrant.status).toBe(201);
    expect(state.createdRoles).toHaveLength(1);
  });
});
