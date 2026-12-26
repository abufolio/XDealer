import 'reflect-metadata';

import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { describe, beforeAll, afterAll, beforeEach, it, expect } from 'vitest';

import { AdminRepository } from './admin.repository.js';
import { PlatformOperatorBootstrapService } from './platform-operator.bootstrap.js';

const DATABASE_URL = process.env.DATABASE_URL ?? '';
if (DATABASE_URL.length === 0) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

function makeClient(): PrismaClient {
  const pool = new Pool({ connectionString: DATABASE_URL, max: 4 });
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

const USER_ID = '99999999-9999-4999-8999-999999999999';

describe('platform operator bootstrap PostgreSQL integration', () => {
  let prisma: PrismaClient;

  beforeAll(async () => {
    prisma = makeClient();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "role_permissions", "user_roles", "user_permissions", "permissions", "roles", "users" CASCADE',
    );
  });

  function makeService(auditRecord: (tx: unknown, input: unknown) => Promise<unknown>) {
    const repository = new AdminRepository(prisma as never);
    return new PlatformOperatorBootstrapService(
      repository,
      { record: auditRecord } as never,
    );
  }

  async function insertUser(status: 'active' | 'blocked' | 'deleted' = 'active') {
    await prisma.user.create({
      data: {
        id: USER_ID,
        phone: '+998901234567',
        fullName: 'Bootstrap Target',
        status,
        deletedAt: status === 'deleted'
          ? new Date('2026-12-21T10:00:00.000Z')
          : null,
        preferredLanguage: 'uz-Latn',
      },
    });
  }

  it('bootstraps the first Super Admin once', async () => {
    await insertUser();
    const service = makeService(async () => ({}));

    const first = await service.bootstrapFirstSuperAdmin(USER_ID);
    expect(first.roleAssigned).toBe(true);
    expect(first.roleCreated).toBe(true);

    const role = await prisma.role.findUnique({ where: { code: 'super_admin' } });
    expect(role?.scope).toBe('platform');
    const assignment = await prisma.userRole.findFirst({ where: { userId: USER_ID, revokedAt: null } });
    expect(assignment).not.toBeNull();

    const second = makeService(async () => ({}));
    await expect(second.bootstrapFirstSuperAdmin(USER_ID)).rejects.toBeTruthy();
  });

  it('rejects inactive, deleted, and missing users', async () => {
    const service = makeService(async () => ({}));

    await insertUser('blocked');
    await expect(service.bootstrapFirstSuperAdmin(USER_ID)).rejects.toBeTruthy();
    await prisma.user.deleteMany({ where: { id: USER_ID } });

    await insertUser('deleted');
    await expect(service.bootstrapFirstSuperAdmin(USER_ID)).rejects.toBeTruthy();
    await prisma.user.deleteMany({ where: { id: USER_ID } });

    await expect(service.bootstrapFirstSuperAdmin(USER_ID)).rejects.toBeTruthy();
  });

  it('allows at most one concurrent bootstrap', async () => {
    await insertUser();
    const service = makeService(async () => ({}));

    const results = await Promise.allSettled([
      service.bootstrapFirstSuperAdmin(USER_ID),
      service.bootstrapFirstSuperAdmin(USER_ID),
    ]);

    const successes = results.filter((result) => result.status === 'fulfilled');
    const failures = results.filter((result) => result.status === 'rejected');
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    expect(await prisma.userRole.count()).toBe(1);
  });

  it('rolls back when audit fails', async () => {
    await insertUser();
    const service = makeService(async () => {
      throw new Error('audit insert failed');
    });

    await expect(service.bootstrapFirstSuperAdmin(USER_ID)).rejects.toThrow('audit insert failed');
    expect(await prisma.role.count()).toBe(0);
    expect(await prisma.userRole.count()).toBe(0);
  });

  it('does not assign a role to any other user', async () => {
    await insertUser();
    const service = makeService(async () => ({}));

    await service.bootstrapFirstSuperAdmin(USER_ID);

    expect(await prisma.userRole.count()).toBe(1);
    expect(await prisma.userRole.findFirst({ where: { userId: USER_ID } })).not.toBeNull();
  });
});
