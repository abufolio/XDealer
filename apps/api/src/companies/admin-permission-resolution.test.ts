import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthorizationRequest } from '../common/authorization.js';
import { PersistedAuthorizationProvider } from '../auth/persisted-authorization.provider.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AuthorizationResolutionService } from './authorization-resolution.service.js';

const ACTOR = '11111111-1111-4111-8111-111111111111';
const COMPANY = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const NOW = new Date('2026-12-31T12:00:00.000Z');
const FUTURE = new Date(NOW.getTime() + 60_000);
const PAST = new Date(NOW.getTime() - 1);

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

interface State {
  user: { id: string; status: string; deletedAt: Date | null } | null;
  platformAssignments: PlatformAssignment[];
  grants: GrantRow[];
  membership: MembershipRow | null;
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

function makeHarness() {
  const state: State = {
    user: { id: ACTOR, status: 'active', deletedAt: null },
    platformAssignments: [],
    grants: [],
    membership: null,
  };
  const prisma = {
    user: {
      findFirst: vi.fn(async (args: { where?: { id?: string; status?: string } }) => {
        if (state.user === null) {
          return null;
        }
        if (args.where?.id !== state.user.id) {
          return null;
        }
        if (args.where.status === 'active' && state.user.status !== 'active') {
          return null;
        }
        if (state.user.deletedAt !== null) {
          return null;
        }
        return { ...state.user };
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
          return { ...membership, role: roleSelection(membership.role) };
        },
      ),
    },
    userRole: {
      findMany: vi.fn(
        async (args: { where?: { userId?: string; revokedAt?: null; role?: { scope?: string } } }) =>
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
            companyId?: string | null;
            revokedAt?: null;
            OR?: readonly { companyId?: string | null }[];
          };
        }) =>
          state.grants
            .filter((grant) => {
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
  };
  const resolution = new AuthorizationResolutionService(prisma as unknown as PrismaService);
  const provider = new PersistedAuthorizationProvider(resolution, () => NOW);
  return { state, provider };
}

function platformRequest(permission: 'dealer:read' | 'dealer:moderate'): AuthorizationRequest {
  return { actorUserId: ACTOR, permission, companyId: null };
}

function companyRequest(
  permission: 'dealer:read' | 'dealer:moderate' | 'dealer:staff_manage',
): AuthorizationRequest {
  return { actorUserId: ACTOR, permission, companyId: COMPANY };
}

describe('dealer authorization separation (ADMIN-03, ODR-ADMIN-01)', () => {
  let harness: ReturnType<typeof makeHarness>;

  beforeEach(() => {
    harness = makeHarness();
  });

  it('Case A: dealer:read only allows reads and denies moderation', async () => {
    harness.state.platformAssignments.push({
      userId: ACTOR,
      revokedAt: null,
      role: { scope: 'platform', codes: ['dealer:read'] },
    });

    await expect(harness.provider.authorize(platformRequest('dealer:read'))).resolves.toEqual({
      allowed: true,
    });
    await expect(harness.provider.authorize(platformRequest('dealer:moderate'))).resolves.toEqual({
      allowed: false,
    });
  });

  it('Case B: dealer:moderate only allows moderation and denies reads', async () => {
    harness.state.platformAssignments.push({
      userId: ACTOR,
      revokedAt: null,
      role: { scope: 'platform', codes: ['dealer:moderate'] },
    });

    await expect(harness.provider.authorize(platformRequest('dealer:moderate'))).resolves.toEqual({
      allowed: true,
    });
    await expect(harness.provider.authorize(platformRequest('dealer:read'))).resolves.toEqual({
      allowed: false,
    });
  });

  it('Case C: both permissions allow both checks', async () => {
    harness.state.platformAssignments.push({
      userId: ACTOR,
      revokedAt: null,
      role: { scope: 'platform', codes: ['dealer:read', 'dealer:moderate'] },
    });

    await expect(harness.provider.authorize(platformRequest('dealer:read'))).resolves.toEqual({
      allowed: true,
    });
    await expect(harness.provider.authorize(platformRequest('dealer:moderate'))).resolves.toEqual({
      allowed: true,
    });
  });

  it('Case D: neither permission denies both checks', async () => {
    harness.state.platformAssignments.push({
      userId: ACTOR,
      revokedAt: null,
      role: { scope: 'platform', codes: ['catalog:read'] },
    });

    await expect(harness.provider.authorize(platformRequest('dealer:read'))).resolves.toEqual({
      allowed: false,
    });
    await expect(harness.provider.authorize(platformRequest('dealer:moderate'))).resolves.toEqual({
      allowed: false,
    });
  });

  it('Case E: company-only role and grants never authorize platform dealer administration', async () => {
    harness.state.membership = {
      id: 'member-1',
      companyId: COMPANY,
      userId: ACTOR,
      status: 'active',
      role: { scope: 'company', codes: ['dealer:read', 'dealer:moderate', 'dealer:staff_manage'] },
    };
    harness.state.grants.push(
      { companyId: COMPANY, code: 'dealer:read', expiresAt: FUTURE, revokedAt: null },
      { companyId: COMPANY, code: 'dealer:moderate', expiresAt: FUTURE, revokedAt: null },
    );

    for (const permission of ['dealer:read', 'dealer:moderate'] as const) {
      await expect(harness.provider.authorize(platformRequest(permission))).resolves.toEqual({
        allowed: false,
      });
      // Legacy company-scoped rows must not surface platform-only permissions
      // even when the request carries a company scope.
      await expect(harness.provider.authorize(companyRequest(permission))).resolves.toEqual({
        allowed: false,
      });
    }
    // A legitimate company permission is preserved.
    await expect(harness.provider.authorize(companyRequest('dealer:staff_manage'))).resolves.toEqual(
      { allowed: true },
    );
  });

  it('Case F: an expired individual grant contributes no access', async () => {
    harness.state.grants.push({
      companyId: null,
      code: 'dealer:read',
      expiresAt: PAST,
      revokedAt: null,
    });

    await expect(harness.provider.authorize(platformRequest('dealer:read'))).resolves.toEqual({
      allowed: false,
    });
  });

  it('Case G: a revoked individual grant contributes no access', async () => {
    harness.state.grants.push({
      companyId: null,
      code: 'dealer:moderate',
      expiresAt: FUTURE,
      revokedAt: NOW,
    });

    await expect(harness.provider.authorize(platformRequest('dealer:moderate'))).resolves.toEqual({
      allowed: false,
    });
  });

  it('Case H: revoking one source keeps access supplied by another active source', async () => {
    harness.state.platformAssignments.push({
      userId: ACTOR,
      revokedAt: null,
      role: { scope: 'platform', codes: ['dealer:read'] },
    });
    harness.state.grants.push({
      companyId: null,
      code: 'dealer:read',
      expiresAt: FUTURE,
      revokedAt: NOW,
    });

    await expect(harness.provider.authorize(platformRequest('dealer:read'))).resolves.toEqual({
      allowed: true,
    });

    harness.state.platformAssignments.length = 0;
    harness.state.grants.push({
      companyId: null,
      code: 'dealer:read',
      expiresAt: FUTURE,
      revokedAt: null,
    });

    await expect(harness.provider.authorize(platformRequest('dealer:read'))).resolves.toEqual({
      allowed: true,
    });
  });

  it.each([
    ['blocked', { id: ACTOR, status: 'blocked', deletedAt: null }],
    ['soft-deleted', { id: ACTOR, status: 'active', deletedAt: NOW }],
  ])('Case I: a %s user gets no authorization', async (_name, user) => {
    harness.state.user = user;
    harness.state.platformAssignments.push({
      userId: ACTOR,
      revokedAt: null,
      role: { scope: 'platform', codes: ['dealer:read', 'dealer:moderate'] },
    });

    await expect(harness.provider.authorize(platformRequest('dealer:read'))).resolves.toEqual({
      allowed: false,
    });
    await expect(harness.provider.authorize(platformRequest('dealer:moderate'))).resolves.toEqual({
      allowed: false,
    });
  });

  it('Case J: Super Admin access follows explicit mapped permissions only', async () => {
    harness.state.platformAssignments.push({
      userId: ACTOR,
      revokedAt: null,
      role: {
        scope: 'platform',
        codes: ['role:manage', 'settings:manage', 'dealer:read', 'dealer:moderate'],
      },
    });

    await expect(harness.provider.authorize(platformRequest('dealer:read'))).resolves.toEqual({
      allowed: true,
    });
    await expect(harness.provider.authorize(platformRequest('dealer:moderate'))).resolves.toEqual({
      allowed: true,
    });

    // An old Super Admin mapping without dealer permissions gets no bypass.
    harness.state.platformAssignments = [
      {
        userId: ACTOR,
        revokedAt: null,
        role: { scope: 'platform', codes: ['role:manage', 'settings:manage'] },
      },
    ];

    await expect(harness.provider.authorize(platformRequest('dealer:read'))).resolves.toEqual({
      allowed: false,
    });
    await expect(harness.provider.authorize(platformRequest('dealer:moderate'))).resolves.toEqual({
      allowed: false,
    });
  });
});
