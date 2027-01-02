import 'reflect-metadata';

import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest';

import {
  AvailabilityStatus,
  CompanyStatus,
  CompanyType,
  MemberStatus,
  OfferStatus,
  ProductBaseUnit,
  ProductDimension,
  ProductStatus,
  RoleScope,
  SellingUnit,
} from '../generated/prisma/enums.js';
import { AUTHORIZATION_ROLES } from '@xdealer/shared';
import { AdminCompaniesReadService } from './admin-companies-read.service.js';
import { AdminRepository } from './admin.repository.js';
import { AuthorizationResolutionService } from '../companies/authorization-resolution.service.js';
import { PersistedAuthorizationProvider } from '../auth/persisted-authorization.provider.js';
import { CompaniesService } from '../companies/companies.service.js';
import { CompaniesRepository } from '../companies/companies.repository.js';
import { StoreSearchService } from '../store-search/store-search.service.js';
import { StoreSearchRepository } from '../store-search/store-search.repository.js';
import { StoreContextResolver } from '../store-search/store-context.resolver.js';

const DATABASE_URL = process.env.DATABASE_URL ?? '';
if (DATABASE_URL.length === 0) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

function makeClient(): PrismaClient {
  const pool = new Pool({ connectionString: DATABASE_URL, max: 4 });
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

const NOW = new Date('2026-12-31T12:00:00.000Z');
const FUTURE = new Date(NOW.getTime() + 86_400_000);
const PAST = new Date(NOW.getTime() - 86_400_000);

const OWNER = uuid(601);
const READER = uuid(602);
const MODERATOR = uuid(603);
const DEALER = uuid(604);
const REGION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ROLE_READER = uuid(611);
const ROLE_MODERATOR = uuid(612);
const ROLE_STORE = uuid(613);
const PERM_READ = uuid(621);
const PERM_MODERATE = uuid(622);
const LOGO_POLICY = {
  allowedHosts: ['cdn.example.test'],
  isProduction: false,
};

describe('ADMIN-05 integrated backend acceptance PostgreSQL', () => {
  let prisma: PrismaClient;
  let provider: PersistedAuthorizationProvider;
  let adminReads: AdminCompaniesReadService;
  let companies: CompaniesService;

  beforeAll(async () => {
    prisma = makeClient();
    const resolution = new AuthorizationResolutionService(prisma as never);
    provider = new PersistedAuthorizationProvider(resolution, () => NOW);
    adminReads = new AdminCompaniesReadService(
      new AdminRepository(prisma as never),
      provider,
      LOGO_POLICY,
    );
    companies = new CompaniesService(
      new CompaniesRepository(prisma as never),
      undefined,
      LOGO_POLICY,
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
        { id: OWNER, phone: '+998900000601', fullName: 'Owner', status: 'active' },
        { id: READER, phone: '+998900000602', fullName: 'Reader', status: 'active' },
        { id: MODERATOR, phone: '+998900000603', fullName: 'Moderator', status: 'active' },
      ],
    });

    await prisma.permission.createMany({
      data: [
        { id: PERM_READ, code: 'dealer:read', description: 'Read dealers' },
        { id: PERM_MODERATE, code: 'dealer:moderate', description: 'Moderate dealers' },
      ],
    });

    await prisma.role.createMany({
      data: [
        { id: ROLE_READER, code: 'dealer_read_test', name: 'Dealer Read', scope: RoleScope.platform },
        { id: ROLE_MODERATOR, code: 'dealer_moderate_test', name: 'Dealer Moderate', scope: RoleScope.platform },
        { id: ROLE_STORE, code: 'store', name: 'Store', scope: RoleScope.company },
      ],
    });

    await prisma.rolePermission.createMany({
      data: [
        { roleId: ROLE_READER, permissionId: PERM_READ },
        { roleId: ROLE_MODERATOR, permissionId: PERM_MODERATE },
      ],
    });

    await prisma.userRole.createMany({
      data: [
        { id: uuid(631), userId: READER, roleId: ROLE_READER, grantedBy: OWNER },
        { id: uuid(632), userId: MODERATOR, roleId: ROLE_MODERATOR, grantedBy: OWNER },
      ],
    });

    await prisma.company.create({
      data: {
        id: DEALER,
        type: CompanyType.dealer,
        name: 'Acceptance Dealer',
        stir: '901000099',
        status: CompanyStatus.verified,
        regionId: REGION,
        primaryUserId: OWNER,
        logoUrl: 'https://unknown.example.test/unsafe.png',
      },
    });

    await prisma.dealer.create({
      data: {
        id: uuid(641),
        companyId: DEALER,
        phone: '+998909999999',
        telegramUsername: null,
      },
    });
  });

  it('does not rewrite stored invalid logos and projects them as null in admin and company reads', async () => {
    const detail = await adminReads.getDealerCompany(READER, DEALER);
    expect(detail.data.logoUrl).toBeNull();
    const stored = await prisma.company.findUniqueOrThrow({ where: { id: DEALER } });
    expect(stored.logoUrl).toBe('https://unknown.example.test/unsafe.png');

    const company = await companies.getCompany(OWNER, DEALER);
    expect(company.logoUrl).toBeNull();
  });

  it('allows an unrelated company update beside an invalid stored logo and rejects a bad logo change', async () => {
    const updated = await companies.updateCompany(OWNER, DEALER, { name: 'Renamed Dealer' });
    expect(updated.name).toBe('Renamed Dealer');
    expect(updated.logoUrl).toBeNull();

    await expect(
      companies.updateCompany(OWNER, DEALER, { logoUrl: 'javascript:alert(1)' }),
    ).rejects.toMatchObject({ response: { code: 'VALIDATION_FAILED' } });

    const stored = await prisma.company.findUniqueOrThrow({ where: { id: DEALER } });
    expect(stored.name).toBe('Renamed Dealer');
    expect(stored.logoUrl).toBe('https://unknown.example.test/unsafe.png');
  });

  it('stores only an approved logo URL and exposes it safely through admin detail', async () => {
    const updated = await companies.updateCompany(OWNER, DEALER, {
      logoUrl: 'https://CDN.Example.Test/logo.png',
    });
    expect(updated.logoUrl).toBe('https://cdn.example.test/logo.png');

    const detail = await adminReads.getDealerCompany(READER, DEALER);
    expect(detail.data.logoUrl).toBe('https://cdn.example.test/logo.png');
  });

  it('uses real authorization resolution to separate read and moderation permissions', async () => {
    const list = await adminReads.listDealerCompanies(READER, {});
    expect(list.data.map((item) => item.id)).toEqual([DEALER]);
    expect(list.data[0]?.logoUrl).toBeNull();

    await expect(adminReads.listDealerCompanies(MODERATOR, {})).rejects.toMatchObject({
      status: 403,
    });

    const dealerOwnerTokens = await provider.authorize({
      actorUserId: OWNER,
      permission: 'dealer:read',
      companyId: null,
    });
    expect(dealerOwnerTokens.allowed).toBe(false);

    const shared = AUTHORIZATION_ROLES.find((role) => role.code === 'dealer_moderator');
    expect(shared?.permissions).toEqual(
      expect.arrayContaining(['dealer:read', 'dealer:moderate']),
    );
  });

  it('ignores expired and revoked individual grants in read authorization', async () => {
    await prisma.userPermission.createMany({
      data: [
        {
          id: uuid(651),
          userId: OWNER,
          permissionId: PERM_READ,
          grantedBy: READER,
          reason: 'expired test',
          expiresAt: PAST,
        },
        {
          id: uuid(652),
          userId: MODERATOR,
          permissionId: PERM_READ,
          grantedBy: READER,
          reason: 'revoked test',
          expiresAt: FUTURE,
          revokedAt: PAST,
          revokedBy: READER,
        },
      ],
    });

    await expect(adminReads.listDealerCompanies(OWNER, {})).rejects.toMatchObject({
      status: 403,
    });
    await expect(adminReads.listDealerCompanies(MODERATOR, {})).rejects.toMatchObject({
      status: 403,
    });
  });

  it('keeps Store Search dealer logo exposure safe for stored invalid values', async () => {
    const store = await prisma.company.create({
      data: {
        id: uuid(661),
        type: CompanyType.store,
        name: 'Acceptance Store',
        status: CompanyStatus.verified,
        regionId: REGION,
        primaryUserId: OWNER,
      },
    });
    await prisma.companyMember.create({
      data: {
        id: uuid(663),
        companyId: store.id,
        userId: OWNER,
        roleId: ROLE_STORE,
        status: MemberStatus.active,
      },
    });
    const product = await prisma.product.create({
      data: {
        id: uuid(664),
        nameUz: 'Acceptance Product',
        brand: 'Brand',
        category: 'Category',
        dimension: ProductDimension.volume,
        baseUnit: ProductBaseUnit.milliliter,
        baseQuantity: '1000',
        status: ProductStatus.active,
      },
    });
    await prisma.dealerOffer.create({
      data: {
        id: uuid(665),
        companyId: DEALER,
        productId: product.id,
        price: '1000',
        currency: 'UZS',
        sellingUnit: SellingUnit.piece,
        packQuantity: null,
        minOrderQty: 1,
        availabilityStatus: AvailabilityStatus.in_stock,
        lastConfirmedAt: NOW,
        status: OfferStatus.active,
      },
    });

    const service = new StoreSearchService(
      new StoreContextResolver(prisma as never),
      new StoreSearchRepository(prisma as never),
      () => NOW,
      LOGO_POLICY,
    );
    const offers = await service.listProductOffers(store.id, product.id, OWNER, {});
    expect(offers.data.offers).toHaveLength(1);
    expect(offers.data.offers[0]?.dealer.logoUrl).toBeNull();
    expect(JSON.stringify(offers)).not.toContain('unknown.example.test');
  });
});
