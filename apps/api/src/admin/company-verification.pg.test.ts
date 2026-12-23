import 'reflect-metadata';

import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { describe, beforeAll, afterAll, beforeEach, it, expect, vi } from 'vitest';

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
import { AdminRepository } from './admin.repository.js';
import { AdminService } from './admin.service.js';
import { AuditRepository } from '../audit/audit.repository.js';
import { AuditService } from '../audit/audit.service.js';
import { StoreContextResolver } from '../store-search/store-context.resolver.js';
import { StoreSearchRepository } from '../store-search/store-search.repository.js';
import { StoreSearchService } from '../store-search/store-search.service.js';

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

const NOW = new Date('2026-12-21T10:00:00.000Z');

const REGION_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_STORE = uuid(901);
const USER_DEALER = uuid(902);
const STORE_A = uuid(903);
const DEALER_PENDING = uuid(904);
const ROLE_STORE = uuid(905);
const PRODUCT = uuid(906);
const OFFER = uuid(907);
const ACTOR = uuid(908);
const ACTOR_2 = uuid(909);

describe('company verification PostgreSQL integration', () => {
  let prisma: PrismaClient;
  let searchService: StoreSearchService;
  let adminService: AdminService;
  let adminService2: AdminService;

  beforeAll(async () => {
    prisma = makeClient();
    const resolver = new StoreContextResolver(prisma as never);
    const repository = new StoreSearchRepository(prisma as never);
    searchService = new StoreSearchService(resolver, repository, () => NOW);
    adminService = new AdminService(
      new AdminRepository(prisma as never),
      new AuditService(new AuditRepository()),
      { authorize: () => ({ allowed: true }) } as never,
    );
    adminService2 = new AdminService(
      new AdminRepository(prisma as never),
      new AuditService(new AuditRepository()),
      { authorize: () => ({ allowed: true }) } as never,
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "dealer_offers", "products", "dealers", "company_members", "companies", "users", "roles", "audit_logs" CASCADE',
    );

    await prisma.user.createMany({
      data: [
        { id: USER_STORE, phone: '+998900000901', fullName: 'Store User', status: 'active' },
        { id: USER_DEALER, phone: '+998900000902', fullName: 'Dealer User', status: 'active' },
        { id: ACTOR, phone: '+998900000903', fullName: 'Actor', status: 'active' },
        { id: ACTOR_2, phone: '+998900000904', fullName: 'Actor 2', status: 'active' },
      ],
    });

    await prisma.role.create({
      data: { id: ROLE_STORE, code: 'store', name: 'Store', scope: RoleScope.company },
    });

    await prisma.company.createMany({
      data: [
        {
          id: STORE_A,
          type: CompanyType.store,
          name: 'Store A',
          status: CompanyStatus.verified,
          primaryUserId: USER_STORE,
          regionId: REGION_A,
        },
        {
          id: DEALER_PENDING,
          type: CompanyType.dealer,
          name: 'Dealer Pending',
          status: CompanyStatus.pending,
          primaryUserId: USER_DEALER,
          regionId: REGION_A,
        },
      ],
    });

    await prisma.dealer.create({
      data: { id: uuid(909), companyId: DEALER_PENDING, phone: '+998909999999', telegramUsername: null },
    });

    await prisma.companyMember.create({
      data: { id: uuid(910), companyId: STORE_A, userId: USER_STORE, roleId: ROLE_STORE, status: MemberStatus.active },
    });

    await prisma.product.create({
      data: {
        id: PRODUCT,
        nameUz: 'Coke',
        brand: 'Coca-Cola',
        category: 'Beverages',
        dimension: ProductDimension.volume,
        baseUnit: ProductBaseUnit.milliliter,
        baseQuantity: '1500' as any,
        status: ProductStatus.active,
        updatedAt: new Date('2026-12-01T00:00:00.000Z'),
      },
    });

    await prisma.dealerOffer.create({
      data: {
        id: OFFER,
        companyId: DEALER_PENDING,
        productId: PRODUCT,
        price: '12000.00' as any,
        currency: 'UZS',
        sellingUnit: SellingUnit.piece,
        packQuantity: null,
        minOrderQty: 1,
        availabilityStatus: AvailabilityStatus.in_stock,
        priceValidUntil: null,
        lastConfirmedAt: NOW,
        status: OfferStatus.active,
      },
    });
  });

  it('excludes a pending dealer before approval and includes it after approval', async () => {
    const before = await searchService.searchProducts(STORE_A, USER_STORE, {
      q: null,
      brand: null,
      category: null,
      barcode: null,
      sort: 'name',
      page: 1,
      limit: 20,
    } as any);
    expect(before.meta.total).toBe(0);

    await adminService.approveCompany(ACTOR, DEALER_PENDING);

    const after = await searchService.searchProducts(STORE_A, USER_STORE, {
      q: null,
      brand: null,
      category: null,
      barcode: null,
      sort: 'name',
      page: 1,
      limit: 20,
    } as any);
    expect(after.meta.total).toBe(1);
    expect(after.data[0]?.id).toBe(PRODUCT);
  });

  it('excludes a rejected or suspended dealer', async () => {
    await adminService.approveCompany(ACTOR, DEALER_PENDING);
    await adminService.suspendCompany(ACTOR, DEALER_PENDING, 'review');

    const result = await searchService.searchProducts(STORE_A, USER_STORE, {
      q: null,
      brand: null,
      category: null,
      barcode: null,
      sort: 'name',
      page: 1,
      limit: 20,
    } as any);
    expect(result.meta.total).toBe(0);
  });

  it('allows exactly one concurrent approval and one audit row', async () => {
    const results = await Promise.allSettled([
      adminService.approveCompany(ACTOR, DEALER_PENDING),
      adminService2.approveCompany(ACTOR_2, DEALER_PENDING),
    ]);

    const successes = results.filter((result) => result.status === 'fulfilled');
    const failures = results.filter((result) => result.status === 'rejected');
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);

    const company = await prisma.company.findUnique({ where: { id: DEALER_PENDING } });
    expect(company?.status).toBe(CompanyStatus.verified);

    const auditCount = await prisma.auditLog.count({
      where: { entityType: 'Company', entityId: DEALER_PENDING, action: 'admin.company.verified' },
    });
    expect(auditCount).toBe(1);
  });

  it('rolls back the company status when audit insertion fails', async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "dealer_offers", "products", "dealers", "company_members", "companies", "users", "roles", "audit_logs" CASCADE',
    );
    await prisma.user.create({
      data: { id: USER_DEALER, phone: '+998900000902', fullName: 'Dealer User', status: 'active' },
    });
    await prisma.user.create({
      data: { id: ACTOR, phone: '+998900000903', fullName: 'Actor', status: 'active' },
    });
    await prisma.company.create({
      data: {
        id: DEALER_PENDING,
        type: CompanyType.dealer,
        name: 'Dealer Pending',
        status: CompanyStatus.pending,
        primaryUserId: USER_DEALER,
        regionId: REGION_A,
      },
    });

    const failingAudit = { record: vi.fn().mockRejectedValue(new Error('audit insert failed')) };
    const failingService = new AdminService(
      new AdminRepository(prisma as never),
      failingAudit as never,
      { authorize: () => ({ allowed: true }) } as never,
    );

    await expect(failingService.approveCompany(ACTOR, DEALER_PENDING)).rejects.toThrow('audit insert failed');

    const company = await prisma.company.findUnique({ where: { id: DEALER_PENDING } });
    expect(company?.status).toBe(CompanyStatus.pending);
    const auditCount = await prisma.auditLog.count({ where: { entityId: DEALER_PENDING } });
    expect(auditCount).toBe(0);
  });
});
