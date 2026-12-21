import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PrismaService } from '../prisma/prisma.service.js';
import { AuthorizationResolutionService } from './authorization-resolution.service.js';

const ACTOR = '11111111-1111-4111-8111-111111111111';
const COMPANY_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const COMPANY_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const NOW = new Date('2026-12-21T12:00:00.000Z');
const FUTURE = new Date(NOW.getTime() + 60_000);
const PAST = new Date(NOW.getTime() - 1);

function roleSelection(scope: string, codes: readonly string[]) {
  return {
    scope,
    rolePermissions: codes.map((code) => ({ permission: { code } })),
  };
}

function grantSelection(
  code: string,
  options: {
    companyId?: string | null;
    expiresAt?: Date;
    revokedAt?: Date | null;
  } = {},
) {
  return {
    companyId: options.companyId ?? null,
    expiresAt: options.expiresAt ?? FUTURE,
    revokedAt: options.revokedAt === undefined ? null : options.revokedAt,
    permission: { code },
  };
}

function makeHarness() {
  const prisma = {
    user: { findFirst: vi.fn() },
    companyMember: { findFirst: vi.fn() },
    userRole: { findMany: vi.fn() },
    userPermission: { findMany: vi.fn() },
  };
  const service = new AuthorizationResolutionService(prisma as unknown as PrismaService);
  return { service, prisma };
}

describe('AuthorizationResolutionService', () => {
  let harness: ReturnType<typeof makeHarness>;

  beforeEach(() => {
    harness = makeHarness();
    harness.prisma.user.findFirst.mockResolvedValue({
      id: ACTOR,
      status: 'active',
      deletedAt: null,
    });
    harness.prisma.companyMember.findFirst.mockResolvedValue(null);
    harness.prisma.userRole.findMany.mockResolvedValue([]);
    harness.prisma.userPermission.findMany.mockResolvedValue([]);
  });

  it('resolves active platform role permissions and active global grants for platform scope', async () => {
    harness.prisma.userRole.findMany.mockResolvedValue([
      {
        userId: ACTOR,
        revokedAt: null,
        role: roleSelection('platform', ['role:manage', 'audit:read']),
      },
    ]);
    harness.prisma.userPermission.findMany.mockResolvedValue([
      grantSelection('plan:manage'),
    ]);

    const result = await harness.service.resolvePermissionCodes(ACTOR, null, NOW);

    expect(result).toEqual(expect.arrayContaining(['role:manage', 'audit:read', 'plan:manage']));
    expect(harness.prisma.user.findFirst).toHaveBeenCalledWith({
      where: { id: ACTOR, status: 'active', deletedAt: null },
      select: { id: true, status: true, deletedAt: true },
    });
    expect(harness.prisma.userRole.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: ACTOR, revokedAt: null, role: { scope: 'platform' } },
      }),
    );
    expect(harness.prisma.userPermission.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: ACTOR, companyId: null, revokedAt: null },
      }),
    );
    expect(harness.prisma.companyMember.findFirst).not.toHaveBeenCalled();
  });

  it('excludes an expired platform grant and includes an unexpired one', async () => {
    harness.prisma.userPermission.findMany.mockResolvedValue([
      grantSelection('plan:manage', { expiresAt: FUTURE }),
      grantSelection('settings:manage', { expiresAt: PAST }),
      grantSelection('audit:read', { expiresAt: NOW }),
    ]);

    const result = await harness.service.resolvePermissionCodes(ACTOR, null, NOW);

    expect(result).toEqual(['plan:manage']);
  });

  it('returns an empty set when no platform permissions exist', async () => {
    await expect(harness.service.resolvePermissionCodes(ACTOR, null, NOW)).resolves.toEqual([]);
  });

  it.each([
    ['missing user', null],
    ['blocked user', { id: ACTOR, status: 'blocked', deletedAt: null }],
    ['deleted user status', { id: ACTOR, status: 'deleted', deletedAt: NOW }],
    ['soft-deleted user', { id: ACTOR, status: 'active', deletedAt: NOW }],
    ['mismatched user id', { id: COMPANY_B, status: 'active', deletedAt: null }],
  ])('denies an inactive or malformed identity: %s', async (_name, user) => {
    harness.prisma.user.findFirst.mockResolvedValue(user);

    await expect(harness.service.resolvePermissionCodes(ACTOR, null, NOW)).resolves.toBeNull();
    expect(harness.prisma.userRole.findMany).not.toHaveBeenCalled();
    expect(harness.prisma.userPermission.findMany).not.toHaveBeenCalled();
  });

  it.each([
    ['malformed actor', ACTOR, 'bad-actor'],
    ['malformed company', COMPANY_A, 'bad-company'],
    ['invalid clock', COMPANY_A, new Date('invalid')],
  ])('validates inputs before querying (%s)', async (_name, companyId, actorOrDate) => {
    if (actorOrDate instanceof Date) {
      await expect(
        harness.service.resolvePermissionCodes(ACTOR, companyId, actorOrDate),
      ).resolves.toBeNull();
    } else if (companyId === ACTOR) {
      await expect(
        harness.service.resolvePermissionCodes(actorOrDate as string, null, NOW),
      ).resolves.toBeNull();
    } else {
      await expect(
        harness.service.resolvePermissionCodes(ACTOR, actorOrDate as string, NOW),
      ).resolves.toBeNull();
    }
    expect(harness.prisma.user.findFirst).not.toHaveBeenCalled();
  });

  it.each([
    ['wrong role scope', { userId: ACTOR, revokedAt: null, role: roleSelection('company', ['role:manage']) }],
    ['revoked assignment returned', { userId: ACTOR, revokedAt: NOW, role: roleSelection('platform', ['role:manage']) }],
    ['wrong assignment user', { userId: COMPANY_B, revokedAt: null, role: roleSelection('platform', ['role:manage']) }],
    ['missing role', { userId: ACTOR, revokedAt: null, role: null }],
    ['empty permission code', { userId: ACTOR, revokedAt: null, role: roleSelection('platform', ['']) }],
    ['malformed role permissions', { userId: ACTOR, revokedAt: null, role: { scope: 'platform', rolePermissions: null } }],
  ])('fails closed on malformed platform role data: %s', async (_name, assignment) => {
    harness.prisma.userRole.findMany.mockResolvedValue([assignment]);

    await expect(harness.service.resolvePermissionCodes(ACTOR, null, NOW)).resolves.toBeNull();
    expect(harness.prisma.userPermission.findMany).not.toHaveBeenCalled();
  });

  it.each([
    ['company-scoped grant returned on platform scope', grantSelection('plan:manage', { companyId: COMPANY_A })],
    ['revoked grant returned', grantSelection('plan:manage', { revokedAt: NOW })],
    ['invalid expiry', grantSelection('plan:manage', { expiresAt: new Date('invalid') })],
    ['missing permission code', { ...grantSelection('plan:manage'), permission: { code: '' } }],
    ['malformed grant row', null],
  ])('fails closed on malformed platform grant data: %s', async (_name, grant) => {
    harness.prisma.userPermission.findMany.mockResolvedValue([grant]);

    await expect(harness.service.resolvePermissionCodes(ACTOR, null, NOW)).resolves.toBeNull();
  });

  it('resolves active company membership role plus global and same-company grants', async () => {
    harness.prisma.companyMember.findFirst.mockResolvedValue({
      id: 'member-1',
      companyId: COMPANY_A,
      userId: ACTOR,
      status: 'active',
      role: roleSelection('company', ['dealer:staff_manage']),
    });
    harness.prisma.userPermission.findMany.mockResolvedValue([
      grantSelection('dealer:update', { companyId: COMPANY_A }),
      grantSelection('dealer:update', { companyId: null }),
      grantSelection('offer:create', { companyId: COMPANY_A }),
    ]);

    const result = await harness.service.resolvePermissionCodes(ACTOR, COMPANY_A, NOW);

    expect(result).toEqual(expect.arrayContaining(['dealer:staff_manage', 'dealer:update', 'offer:create']));
    expect(harness.prisma.companyMember.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId: COMPANY_A, userId: ACTOR, status: 'active' },
      }),
    );
    expect(harness.prisma.userPermission.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: ACTOR,
          revokedAt: null,
          OR: [{ companyId: COMPANY_A }, { companyId: null }],
        },
      }),
    );
    expect(harness.prisma.userRole.findMany).not.toHaveBeenCalled();
  });

  it('requires active membership for company scope and does not fall back to global grants', async () => {
    harness.prisma.companyMember.findFirst.mockResolvedValue(null);

    await expect(
      harness.service.resolvePermissionCodes(ACTOR, COMPANY_A, NOW),
    ).resolves.toEqual([]);
    expect(harness.prisma.userPermission.findMany).not.toHaveBeenCalled();
  });

  it.each([
    ['removed membership', { id: 'm', companyId: COMPANY_A, userId: ACTOR, status: 'removed', role: roleSelection('company', ['dealer:staff_manage']) }],
    ['wrong company', { id: 'm', companyId: COMPANY_B, userId: ACTOR, status: 'active', role: roleSelection('company', ['dealer:staff_manage']) }],
    ['wrong user', { id: 'm', companyId: COMPANY_A, userId: COMPANY_B, status: 'active', role: roleSelection('company', ['dealer:staff_manage']) }],
    ['platform role on membership', { id: 'm', companyId: COMPANY_A, userId: ACTOR, status: 'active', role: roleSelection('platform', ['dealer:staff_manage']) }],
    ['missing role', { id: 'm', companyId: COMPANY_A, userId: ACTOR, status: 'active', role: null }],
    ['malformed role permissions', { id: 'm', companyId: COMPANY_A, userId: ACTOR, status: 'active', role: { scope: 'company', rolePermissions: 'bad' } }],
    ['empty permission code', { id: 'm', companyId: COMPANY_A, userId: ACTOR, status: 'active', role: roleSelection('company', ['']) }],
  ])('fails closed on invalid membership data: %s', async (_name, membership) => {
    harness.prisma.companyMember.findFirst.mockResolvedValue(membership);

    await expect(
      harness.service.resolvePermissionCodes(ACTOR, COMPANY_A, NOW),
    ).resolves.toBeNull();
    expect(harness.prisma.userPermission.findMany).not.toHaveBeenCalled();
  });

  it('excludes expired company and global grants while keeping active ones', async () => {
    harness.prisma.companyMember.findFirst.mockResolvedValue({
      id: 'member-1',
      companyId: COMPANY_A,
      userId: ACTOR,
      status: 'active',
      role: roleSelection('company', []),
    });
    harness.prisma.userPermission.findMany.mockResolvedValue([
      grantSelection('dealer:staff_manage', { companyId: COMPANY_A, expiresAt: FUTURE }),
      grantSelection('dealer:update', { companyId: COMPANY_A, expiresAt: PAST }),
      grantSelection('offer:read', { companyId: null, expiresAt: NOW }),
      grantSelection('offer:update', { companyId: null, expiresAt: FUTURE }),
    ]);

    const result = await harness.service.resolvePermissionCodes(ACTOR, COMPANY_A, NOW);

    expect(result).toEqual(expect.arrayContaining(['dealer:staff_manage', 'offer:update']));
    expect(result).not.toContain('dealer:update');
    expect(result).not.toContain('offer:read');
  });

  it.each([
    ['foreign company grant returned', grantSelection('dealer:staff_manage', { companyId: COMPANY_B })],
    ['revoked company grant returned', grantSelection('dealer:staff_manage', { companyId: COMPANY_A, revokedAt: NOW })],
    ['invalid company grant expiry', grantSelection('dealer:staff_manage', { companyId: COMPANY_A, expiresAt: new Date('invalid') })],
    ['malformed company grant', null],
  ])('fails closed on malformed company grant data: %s', async (_name, grant) => {
    harness.prisma.companyMember.findFirst.mockResolvedValue({
      id: 'member-1',
      companyId: COMPANY_A,
      userId: ACTOR,
      status: 'active',
      role: roleSelection('company', ['dealer:update']),
    });
    harness.prisma.userPermission.findMany.mockResolvedValue([grant]);

    await expect(
      harness.service.resolvePermissionCodes(ACTOR, COMPANY_A, NOW),
    ).resolves.toBeNull();
  });

  it('does not let a platform role satisfy a company-scoped permission check', async () => {
    harness.prisma.companyMember.findFirst.mockResolvedValue({
      id: 'member-1',
      companyId: COMPANY_A,
      userId: ACTOR,
      status: 'active',
      role: roleSelection('company', []),
    });
    harness.prisma.userPermission.findMany.mockResolvedValue([]);
    harness.prisma.userRole.findMany.mockResolvedValue([
      {
        userId: ACTOR,
        revokedAt: null,
        role: roleSelection('platform', ['catalog:create', 'catalog:update']),
      },
    ]);

    const result = await harness.service.resolvePermissionCodes(ACTOR, COMPANY_A, NOW);

    expect(result).not.toContain('catalog:create');
    expect(result).not.toContain('catalog:update');
    expect(harness.prisma.userRole.findMany).not.toHaveBeenCalled();
  });

  it('propagates persistence errors so the provider can fail closed', async () => {
    harness.prisma.user.findFirst.mockRejectedValue(new Error('database down'));
    await expect(harness.service.resolvePermissionCodes(ACTOR, null, NOW)).rejects.toThrow(
      'database down',
    );
  });
});
