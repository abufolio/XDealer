import 'reflect-metadata';

import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { describe, beforeAll, afterAll, beforeEach, it, expect } from 'vitest';
import { vi } from 'vitest';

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

describe('authorization catalog provisioning PostgreSQL integration', () => {
  let prisma: PrismaClient;
  let service: AuthorizationCatalogProvisioningService;

  beforeAll(async () => {
    prisma = makeClient();
    const repository = new AdminRepository(prisma as never);
    service = new AuthorizationCatalogProvisioningService(
      repository,
      { record: vi.fn().mockResolvedValue({}) } as never,
      { authorize: async () => ({ allowed: true }) } as never,
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "role_permissions", "user_roles", "user_permissions", "permissions", "roles" CASCADE',
    );
  });

  it('provisions the catalog moderator role idempotently', async () => {
    const first = await service.provisionPlatformCatalogModeratorRole(
      '11111111-1111-4111-8111-111111111111',
    );
    expect(first.role.created).toBe(true);
    expect(first.permissions).toHaveLength(3);
    expect(first.mappings).toHaveLength(3);

    expect(await prisma.role.count()).toBe(1);
    expect(await prisma.permission.count()).toBe(3);
    expect(await prisma.rolePermission.count()).toBe(3);
    expect(await prisma.userRole.count()).toBe(0);
    expect(await prisma.userPermission.count()).toBe(0);

    const second = await service.provisionPlatformCatalogModeratorRole(
      '11111111-1111-4111-8111-111111111111',
    );
    expect(second.role.created).toBe(false);
    expect(second.permissions.every((item) => !item.created)).toBe(true);
    expect(second.mappings.every((item) => !item.created)).toBe(true);

    expect(await prisma.role.count()).toBe(1);
    expect(await prisma.permission.count()).toBe(3);
    expect(await prisma.rolePermission.count()).toBe(3);
  });
});
