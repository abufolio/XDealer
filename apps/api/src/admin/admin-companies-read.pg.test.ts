import 'reflect-metadata';

import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { NotFoundException } from '@nestjs/common';
import { PrismaClient } from '../generated/prisma/client.js';
import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest';

import {
  CompanyStatus,
  CompanyType,
  MemberStatus,
  RoleScope,
} from '../generated/prisma/enums.js';
import { AdminCompaniesReadService } from './admin-companies-read.service.js';
import { AdminRepository } from './admin.repository.js';
import { AuthorizationResolutionService } from '../companies/authorization-resolution.service.js';
import { PersistedAuthorizationProvider } from '../auth/persisted-authorization.provider.js';

const DATABASE_URL = process.env.DATABASE_URL ?? '';
if (DATABASE_URL.length === 0) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

function makeClient(): PrismaClient {
  const pool = new Pool({ connectionString: DATABASE_URL, max: 8 });
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

const NOW = new Date('2026-12-31T12:00:00.000Z');
const FUTURE = new Date(NOW.getTime() + 86_400_000);
const PAST = new Date(NOW.getTime() - 86_400_000);

const ACTOR = uuid(101);
const MODERATOR = uuid(102);
const GRANT_USER = uuid(103);
const OWNER = uuid(104);
const ROLE_PLATFORM_READER = uuid(201);
const ROLE_PLATFORM_MODERATOR = uuid(202);
const ROLE_COMPANY_READER = uuid(203);
const PERMISSION_READ = uuid(301);
const PERMISSION_MODERATE = uuid(302);

const REGION_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const REGION_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const DEALER_A = uuid(401);
const DEALER_B = uuid(402);
const DEALER_C = uuid(403);
const DEALER_DELETED = uuid(404);
const STORE = uuid(405);

describe('admin dealer read PostgreSQL integration', () => {
  let prisma: PrismaClient;
  let service: AdminCompaniesReadService;

  beforeAll(async () => {
    prisma = makeClient();
    const resolution = new AuthorizationResolutionService(prisma as never);
    const provider = new PersistedAuthorizationProvider(resolution, () => NOW);
    service = new AdminCompaniesReadService(
      new AdminRepository(prisma as never),
      provider,
      { allowedHosts: ['cdn.example.test'], isProduction: false },
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "dealer_offers", "products", "dealers", "company_members", "companies", "users", "roles", "permissions", "role_permissions", "user_roles", "user_permissions", "audit_logs" CASCADE',
    );

    await prisma.user.createMany({
      data: [
        { id: ACTOR, phone: '+998900000101', fullName: 'Reader Actor', status: 'active' },
        { id: MODERATOR, phone: '+998900000102', fullName: 'Moderator Actor', status: 'active' },
        { id: GRANT_USER, phone: '+998900000103', fullName: 'Grant User', status: 'active' },
        { id: OWNER, phone: '+998900000104', fullName: 'Company Owner', status: 'active' },
      ],
    });

    await prisma.permission.createMany({
      data: [
        { id: PERMISSION_READ, code: 'dealer:read', description: 'Read dealers' },
        { id: PERMISSION_MODERATE, code: 'dealer:moderate', description: 'Moderate dealers' },
      ],
    });

    await prisma.role.createMany({
      data: [
        { id: ROLE_PLATFORM_READER, code: 'dealer_reader_platform', name: 'Dealer Reader', scope: RoleScope.platform },
        { id: ROLE_PLATFORM_MODERATOR, code: 'dealer_moderator_platform', name: 'Dealer Moderator', scope: RoleScope.platform },
        { id: ROLE_COMPANY_READER, code: 'company_reader_test', name: 'Company Reader', scope: RoleScope.company },
      ],
    });

    await prisma.rolePermission.createMany({
      data: [
        { roleId: ROLE_PLATFORM_READER, permissionId: PERMISSION_READ },
        { roleId: ROLE_PLATFORM_MODERATOR, permissionId: PERMISSION_MODERATE },
        { roleId: ROLE_COMPANY_READER, permissionId: PERMISSION_READ },
      ],
    });

    await prisma.userRole.create({
      data: { id: uuid(501), userId: ACTOR, roleId: ROLE_PLATFORM_READER, grantedBy: OWNER },
    });
    await prisma.userRole.create({
      data: { id: uuid(502), userId: MODERATOR, roleId: ROLE_PLATFORM_MODERATOR, grantedBy: OWNER },
    });

    await prisma.company.createMany({
      data: [
        {
          id: DEALER_A,
          type: CompanyType.dealer,
          name: 'Alpha Dealer',
          stir: '901000001',
          status: CompanyStatus.pending,
          regionId: REGION_A,
          primaryUserId: OWNER,
          createdAt: new Date('2026-12-01T00:00:00.000Z'),
          updatedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
        {
          id: DEALER_B,
          type: CompanyType.dealer,
          name: 'Beta Dealer',
          stir: '901000002',
          status: CompanyStatus.verified,
          regionId: REGION_A,
          primaryUserId: OWNER,
          createdAt: new Date('2026-12-03T00:00:00.000Z'),
          updatedAt: new Date('2026-12-03T00:00:00.000Z'),
        },
        {
          id: DEALER_C,
          type: CompanyType.dealer,
          name: 'Gamma Dealer',
          stir: '901000003',
          status: CompanyStatus.verified,
          regionId: REGION_B,
          primaryUserId: OWNER,
          createdAt: new Date('2026-12-02T00:00:00.000Z'),
          updatedAt: new Date('2026-12-02T00:00:00.000Z'),
        },
        {
          id: DEALER_DELETED,
          type: CompanyType.dealer,
          name: 'Deleted Dealer',
          stir: '901000004',
          status: CompanyStatus.verified,
          regionId: REGION_A,
          primaryUserId: OWNER,
          deletedAt: new Date('2026-12-04T00:00:00.000Z'),
        },
        {
          id: STORE,
          type: CompanyType.store,
          name: 'Store Company',
          status: CompanyStatus.verified,
          regionId: REGION_A,
          primaryUserId: OWNER,
        },
      ],
    });

    await prisma.dealer.createMany({
      data: [
        { id: uuid(601), companyId: DEALER_A, phone: '+998901112233' },
        { id: uuid(602), companyId: DEALER_B, phone: '+998907776655' },
        { id: uuid(603), companyId: DEALER_C, phone: null },
        { id: uuid(604), companyId: DEALER_DELETED, phone: '+998901119999' },
      ],
    });

    await prisma.companyMember.create({
      data: {
        id: uuid(701),
        companyId: DEALER_A,
        userId: GRANT_USER,
        roleId: ROLE_COMPANY_READER,
        status: MemberStatus.active,
      },
    });
  });

  it('lists only active dealer companies and keeps list and count filters consistent', async () => {
    const result = await service.listDealerCompanies(ACTOR, {});

    expect(result.meta).toEqual({ page: 1, limit: 20, total: 3, totalPages: 1 });
    expect(result.data.map((item) => item.id).sort()).toEqual(
      [DEALER_A, DEALER_B, DEALER_C].sort(),
    );
    expect(result.data.every((item) => item.type === 'dealer')).toBe(true);
    expect(result.data.map((item) => item.id)).not.toContain(STORE);
    expect(result.data.map((item) => item.id)).not.toContain(DEALER_DELETED);

    const filtered = await service.listDealerCompanies(ACTOR, {
      status: CompanyStatus.verified,
    });
    expect(filtered.meta.total).toBe(2);
    expect(filtered.data.map((item) => item.id).sort()).toEqual(
      [DEALER_B, DEALER_C].sort(),
    );

    const byRegion = await service.listDealerCompanies(ACTOR, { regionId: REGION_A });
    expect(byRegion.meta.total).toBe(2);
    expect(byRegion.data.map((item) => item.id).sort()).toEqual(
      [DEALER_A, DEALER_B].sort(),
    );

    const byQuery = await service.listDealerCompanies(ACTOR, { q: 'ALPHA' });
    expect(byQuery.meta.total).toBe(1);
    expect(byQuery.data[0]?.id).toBe(DEALER_A);
  });

  it('paginates and sorts deterministically with an id tie-breaker', async () => {
    const nameAsc = await service.listDealerCompanies(ACTOR, {
      sortBy: 'name',
      sortOrder: 'asc',
    });
    expect(nameAsc.data.map((item) => item.name)).toEqual([
      'Alpha Dealer',
      'Beta Dealer',
      'Gamma Dealer',
    ]);

    const createdDesc = await service.listDealerCompanies(ACTOR, {
      sortBy: 'createdAt',
      sortOrder: 'desc',
    });
    expect(createdDesc.data.map((item) => item.id)).toEqual([
      DEALER_B,
      DEALER_C,
      DEALER_A,
    ]);

    const pageTwo = await service.listDealerCompanies(ACTOR, {
      page: 2,
      limit: 1,
      sortBy: 'name',
      sortOrder: 'asc',
    });
    expect(pageTwo.data.map((item) => item.name)).toEqual(['Beta Dealer']);
    expect(pageTwo.meta).toEqual({ page: 2, limit: 1, total: 3, totalPages: 3 });
  });

  it('returns masked detail for a dealer and generic 404 for store, deleted or missing', async () => {
    const detail = await service.getDealerCompany(ACTOR, DEALER_A);
    expect(detail.data.id).toBe(DEALER_A);
    expect(detail.data.maskedPhone).toBe('+**********33');
    expect(detail.data.maskedStir).toBe('*******01');
    expect(JSON.stringify(detail)).not.toContain('+998901112233');
    expect(JSON.stringify(detail)).not.toContain('901000001');

    await expect(service.getDealerCompany(ACTOR, STORE)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      service.getDealerCompany(ACTOR, DEALER_DELETED),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.getDealerCompany(ACTOR, uuid(999))).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('enforces platform permission separation and company-scope isolation', async () => {
    await expect(service.listDealerCompanies(MODERATOR, {})).rejects.toThrow();

    await prisma.userPermission.create({
      data: {
        id: uuid(801),
        userId: GRANT_USER,
        permissionId: PERMISSION_READ,
        companyId: DEALER_A,
        grantedBy: OWNER,
        reason: 'company grant',
        expiresAt: FUTURE,
      },
    });

    await expect(service.listDealerCompanies(GRANT_USER, {})).rejects.toThrow();
  });

  it('resolves active global grants and denies expired or revoked grants', async () => {
    const grant = await prisma.userPermission.create({
      data: {
        id: uuid(802),
        userId: GRANT_USER,
        permissionId: PERMISSION_READ,
        companyId: null,
        grantedBy: OWNER,
        reason: 'support read',
        expiresAt: PAST,
      },
    });

    await expect(service.listDealerCompanies(GRANT_USER, {})).rejects.toThrow();

    await prisma.userPermission.update({
      where: { id: grant.id },
      data: { expiresAt: FUTURE },
    });
    const allowed = await service.listDealerCompanies(GRANT_USER, {});
    expect(allowed.meta.total).toBe(3);

    await prisma.userPermission.update({
      where: { id: grant.id },
      data: { revokedAt: NOW, revokedBy: OWNER },
    });
    await expect(service.listDealerCompanies(GRANT_USER, {})).rejects.toThrow();
  });

  it('keeps a separate platform role effective beside an expired individual grant', async () => {
    await prisma.userPermission.create({
      data: {
        id: uuid(803),
        userId: ACTOR,
        permissionId: PERMISSION_MODERATE,
        companyId: null,
        grantedBy: OWNER,
        reason: 'expired extra',
        expiresAt: PAST,
      },
    });

    const result = await service.listDealerCompanies(ACTOR, {});
    expect(result.meta.total).toBe(3);
  });
});
