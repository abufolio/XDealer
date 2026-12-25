import 'reflect-metadata';

import { UnprocessableEntityException } from '@nestjs/common';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { randomUUID } from 'node:crypto';
import { describe, beforeAll, afterAll, beforeEach, it, expect, vi } from 'vitest';
import { AUTHORIZATION_CATALOG } from '@xdealer/shared';

import { createAuditService } from '../audit/audit.module.js';
import type { AuditService } from '../audit/audit.service.js';
import { AdminRepository } from './admin.repository.js';
import { AuthorizationCatalogProvisioningService } from './authorization-catalog.provisioning.js';

const DATABASE_URL = process.env.DATABASE_URL ?? '';
if (DATABASE_URL.length === 0) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

function makeClient(): PrismaClient {
  const pool = new Pool({ connectionString: DATABASE_URL, max: 4 });
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

let ACTOR_ID: string;

function createActorId(): string {
  return randomUUID();
}

function createActorPhone(): string {
  const suffix = randomUUID().replace(/[^0-9]/g, '').slice(0, 7).padEnd(7, '0');
  return `+99890${suffix}`;
}

describe('authorization catalog provisioning PostgreSQL integration', () => {
  let prisma: PrismaClient;
  let audit: AuditService;
  let authorization: { authorize: ReturnType<typeof vi.fn> };
  let service: AuthorizationCatalogProvisioningService;

  beforeAll(async () => {
    prisma = makeClient();
    audit = createAuditService();
    authorization = {
      authorize: vi.fn().mockResolvedValue({ allowed: true }),
    };
    service = new AuthorizationCatalogProvisioningService(
      new AdminRepository(prisma as never),
      audit,
      authorization as never,
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "audit_logs", "role_permissions", "user_roles", "user_permissions", "permissions", "roles" CASCADE',
    );
    ACTOR_ID = createActorId();
    await prisma.user.create({
      data: {
        id: ACTOR_ID,
        phone: createActorPhone(),
        fullName: 'Catalog Operator',
        status: 'active',
      },
    });
    authorization.authorize.mockClear();
  });

  it('provisions the complete canonical catalog on a clean database and audits without assigning users', async () => {
    const report = await service.provisionSystemCatalog(ACTOR_ID);

    const roleCount = AUTHORIZATION_CATALOG.roles.length;
    const permissionCount = AUTHORIZATION_CATALOG.permissions.length;
    const mappingCount = AUTHORIZATION_CATALOG.roles.reduce(
      (total, role) => total + role.permissions.length,
      0,
    );

    expect(report.roles).toHaveLength(roleCount);
    expect(report.roles.every((role) => role.created)).toBe(true);
    expect(report.permissions).toHaveLength(permissionCount);
    expect(report.permissions.every((permission) => permission.created)).toBe(true);
    expect(report.mappings).toHaveLength(mappingCount);
    expect(report.mappings.every((mapping) => mapping.created)).toBe(true);

    expect(await prisma.role.count()).toBe(roleCount);
    expect(await prisma.permission.count()).toBe(permissionCount);
    expect(await prisma.rolePermission.count()).toBe(mappingCount);
    expect(await prisma.userRole.count()).toBe(0);
    expect(await prisma.userPermission.count()).toBe(0);
    expect(await prisma.companyMember.count({ where: { userId: ACTOR_ID } })).toBe(0);

    for (const expected of AUTHORIZATION_CATALOG.roles) {
      const role = await prisma.role.findUnique({
        where: { code: expected.code },
        include: {
          rolePermissions: {
            include: { permission: { select: { code: true } } },
          },
        },
      });
      expect(role).not.toBeNull();
      expect(role?.name).toBe(expected.name);
      expect(role?.scope).toBe(expected.scope);
      expect(
        role?.rolePermissions.map((entry) => entry.permission.code).sort(),
      ).toEqual([...expected.permissions].sort());
    }

    for (const expected of AUTHORIZATION_CATALOG.permissions) {
      const permission = await prisma.permission.findUnique({
        where: { code: expected.code },
      });
      expect(permission?.description).toBe(expected.description);
    }

    const auditRows = await prisma.auditLog.findMany();
    expect(auditRows).toHaveLength(roleCount + permissionCount + mappingCount);
    expect(auditRows.every((row) => row.actorUserId === ACTOR_ID)).toBe(true);
    expect(auditRows.every((row) => row.actorType === 'user')).toBe(true);
    expect(auditRows.filter((row) => row.action === 'admin.role.created')).toHaveLength(
      roleCount,
    );
    expect(
      auditRows.filter((row) => row.action === 'admin.permission.created'),
    ).toHaveLength(permissionCount);
    expect(
      auditRows.filter((row) => row.action === 'admin.role_permission.mapped'),
    ).toHaveLength(mappingCount);
    expect(
      auditRows.some((row) =>
        ['admin.platform_role.granted', 'admin.user_permission.granted'].includes(row.action),
      ),
    ).toBe(false);
    expect(authorization.authorize).toHaveBeenCalledWith({
      actorUserId: ACTOR_ID,
      permission: 'role:manage',
      companyId: null,
    });
  });

  it('is idempotent on a second run with no writes or new audit rows', async () => {
    await service.provisionSystemCatalog(ACTOR_ID);
    const countsBefore = {
      roles: await prisma.role.count(),
      permissions: await prisma.permission.count(),
      mappings: await prisma.rolePermission.count(),
      audit: await prisma.auditLog.count(),
    };

    const second = await service.provisionSystemCatalog(ACTOR_ID);

    expect(second.roles.every((role) => !role.created)).toBe(true);
    expect(second.permissions.every((permission) => !permission.created)).toBe(true);
    expect(second.mappings.every((mapping) => !mapping.created)).toBe(true);
    expect(await prisma.role.count()).toBe(countsBefore.roles);
    expect(await prisma.permission.count()).toBe(countsBefore.permissions);
    expect(await prisma.rolePermission.count()).toBe(countsBefore.mappings);
    expect(await prisma.auditLog.count()).toBe(countsBefore.audit);
    expect(await prisma.userRole.count()).toBe(0);
    expect(await prisma.userPermission.count()).toBe(0);
  });

  it('serializes concurrent provisioning runs through the catalog advisory lock', async () => {
    const secondService = new AuthorizationCatalogProvisioningService(
      new AdminRepository(prisma as never),
      audit,
      authorization as never,
    );

    const results = await Promise.all([
      service.provisionSystemCatalog(ACTOR_ID),
      secondService.provisionSystemCatalog(ACTOR_ID),
    ]);

    const roleCount = AUTHORIZATION_CATALOG.roles.length;
    const permissionCount = AUTHORIZATION_CATALOG.permissions.length;
    const mappingCount = AUTHORIZATION_CATALOG.roles.reduce(
      (total, role) => total + role.permissions.length,
      0,
    );
    expect(await prisma.role.count()).toBe(roleCount);
    expect(await prisma.permission.count()).toBe(permissionCount);
    expect(await prisma.rolePermission.count()).toBe(mappingCount);
    expect(results.filter((result) => result.roles.every((role) => role.created))).toHaveLength(1);
    expect(results.filter((result) => result.roles.every((role) => !role.created))).toHaveLength(1);
    expect(await prisma.userRole.count()).toBe(0);
  });

  it('rolls back the whole transaction on an unexpected extra role permission', async () => {
    const roleId = '44444444-4444-4444-8444-444444444444';
    const permissionId = '55555555-5555-4555-8555-555555555555';
    await prisma.role.create({
      data: { id: roleId, code: 'dealer_owner', name: 'Dealer Owner', scope: 'company' },
    });
    await prisma.permission.create({
      data: { id: permissionId, code: 'role:manage', description: 'Manage roles and permissions' },
    });
    await prisma.rolePermission.create({
      data: { roleId, permissionId },
    });

    await expect(service.provisionSystemCatalog(ACTOR_ID)).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );

    expect(await prisma.role.count()).toBe(1);
    expect(await prisma.permission.count()).toBe(1);
    expect(await prisma.rolePermission.count()).toBe(1);
    expect(await prisma.auditLog.count()).toBe(0);
    expect(await prisma.userRole.count()).toBe(0);
  });

  it('rolls back catalog writes when audit insertion fails', async () => {
    const failingService = new AuthorizationCatalogProvisioningService(
      new AdminRepository(prisma as never),
      { record: vi.fn().mockRejectedValue(new Error('audit insert failed')) } as never,
      authorization as never,
    );

    await expect(failingService.provisionSystemCatalog(ACTOR_ID)).rejects.toThrow(
      'audit insert failed',
    );
    expect(await prisma.role.count()).toBe(0);
    expect(await prisma.permission.count()).toBe(0);
    expect(await prisma.rolePermission.count()).toBe(0);
    expect(await prisma.auditLog.count()).toBe(0);
  });
});
