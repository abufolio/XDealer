import 'reflect-metadata';

import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { describe, beforeAll, afterAll, beforeEach, it, expect } from 'vitest';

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
import { Prisma } from '../generated/prisma/client.js';
import { calculateNormalizedPrice } from '../common/pricing/normalized-price.js';
import { AuthorizationResolutionService } from '../companies/authorization-resolution.service.js';
import { StoreContextResolver } from './store-context.resolver.js';
import { StoreSearchRepository } from './store-search.repository.js';
import { StoreSearchService } from './store-search.service.js';

const DATABASE_URL = process.env.DATABASE_URL ?? '';
if (DATABASE_URL.length === 0) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

function makeClient(): PrismaClient {
  const pool = new Pool({ connectionString: DATABASE_URL, max: 6 });
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

const NOW = new Date('2026-12-21T10:00:00.000Z'); // 15:00 Asia/Tashkent, Dec 21
const NOW_NEXT_TASHKENT_DAY = new Date('2026-12-21T20:30:00.000Z'); // 01:30 Asia/Tashkent, Dec 22

const REGION_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const REGION_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const USER_STORE = uuid(101);
const USER_OTHER = uuid(102);
const USER_DEALER = uuid(103);

const STORE_A = uuid(201);
const STORE_B = uuid(202);
const DEALER_A = uuid(301);
const DEALER_B = uuid(302);
const DEALER_REGION_B = uuid(303);
const DEALER_UNVERIFIED = uuid(304);
const DEALER_SUSPENDED = uuid(305);
const DEALER_DELETED = uuid(306);
const DEALER_NO_PROFILE = uuid(307);
const DEALER_USER_COMPANY = uuid(308);

const ROLE_STORE = uuid(401);
const ROLE_DEALER = uuid(402);
const PERMISSION_SEARCH = uuid(403);

const P_VOL = uuid(501);
const P_MASS = uuid(502);
const P_COUNT = uuid(503);
const P_ARCHIVED = uuid(504);
const P_NO_OFFER = uuid(505);

const OFFER_A = uuid(601);
const OFFER_B = uuid(602);
const OFFER_C = uuid(603);
const OFFER_D = uuid(604);
const OFFER_E = uuid(605);
const OFFER_F = uuid(606);

describe('Store Search PostgreSQL integration', () => {
  let prisma: PrismaClient;
  let resolver: StoreContextResolver;
  let repository: StoreSearchRepository;
  let service: StoreSearchService;

  beforeAll(async () => {
    prisma = makeClient();
    resolver = new StoreContextResolver(prisma as never);
    repository = new StoreSearchRepository(prisma as never);
    service = new StoreSearchService(resolver, repository, () => NOW);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "dealer_offers", "products", "dealers", "company_members", "companies", "users", "roles", "permissions", "role_permissions" CASCADE',
    );

    await prisma.user.createMany({
      data: [
        { id: USER_STORE, phone: '+998900000101', fullName: 'Store User', status: 'active' },
        { id: USER_OTHER, phone: '+998900000102', fullName: 'Other Store User', status: 'active' },
        { id: USER_DEALER, phone: '+998900000103', fullName: 'Dealer User', status: 'active' },
      ],
    });

    await prisma.role.createMany({
      data: [
        { id: ROLE_STORE, code: 'store', name: 'Store', scope: RoleScope.company },
        { id: ROLE_DEALER, code: 'dealer_owner', name: 'Dealer Owner', scope: RoleScope.company },
      ],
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
          id: STORE_B,
          type: CompanyType.store,
          name: 'Store B',
          status: CompanyStatus.verified,
          primaryUserId: USER_OTHER,
          regionId: REGION_B,
        },
        {
          id: DEALER_A,
          type: CompanyType.dealer,
          name: 'Dealer A',
          status: CompanyStatus.verified,
          primaryUserId: USER_DEALER,
          regionId: REGION_A,
          stir: '903000001',
        },
        {
          id: DEALER_B,
          type: CompanyType.dealer,
          name: 'Dealer B',
          status: CompanyStatus.verified,
          primaryUserId: USER_DEALER,
          regionId: REGION_A,
          stir: '903000002',
        },
        {
          id: DEALER_REGION_B,
          type: CompanyType.dealer,
          name: 'Dealer B Region',
          status: CompanyStatus.verified,
          primaryUserId: USER_DEALER,
          regionId: REGION_B,
          stir: '903000003',
        },
        {
          id: DEALER_UNVERIFIED,
          type: CompanyType.dealer,
          name: 'Dealer Unverified',
          status: CompanyStatus.pending,
          primaryUserId: USER_DEALER,
          regionId: REGION_A,
          stir: '903000004',
        },
        {
          id: DEALER_SUSPENDED,
          type: CompanyType.dealer,
          name: 'Dealer Suspended',
          status: CompanyStatus.suspended,
          primaryUserId: USER_DEALER,
          regionId: REGION_A,
          stir: '903000005',
        },
        {
          id: DEALER_DELETED,
          type: CompanyType.dealer,
          name: 'Dealer Deleted',
          status: CompanyStatus.verified,
          primaryUserId: USER_DEALER,
          regionId: REGION_A,
          deletedAt: NOW,
          stir: '903000006',
        },
        {
          id: DEALER_NO_PROFILE,
          type: CompanyType.dealer,
          name: 'Dealer No Profile',
          status: CompanyStatus.verified,
          primaryUserId: USER_DEALER,
          regionId: REGION_A,
          stir: '903000007',
        },
        {
          id: DEALER_USER_COMPANY,
          type: CompanyType.dealer,
          name: 'Dealer User Company',
          status: CompanyStatus.verified,
          primaryUserId: USER_DEALER,
          regionId: REGION_A,
          stir: '903000008',
        },
      ],
    });

    await prisma.dealer.createMany({
      data: [
        {
          id: uuid(701),
          companyId: DEALER_A,
          phone: '+998901112233',
          telegramUsername: 'secret_dealer_tg',
        },
        { id: uuid(702), companyId: DEALER_B, phone: '+998902223344', telegramUsername: null },
        { id: uuid(703), companyId: DEALER_REGION_B, phone: '+998903334455', telegramUsername: null },
        { id: uuid(704), companyId: DEALER_UNVERIFIED, phone: '+998904445566', telegramUsername: null },
        { id: uuid(705), companyId: DEALER_SUSPENDED, phone: '+998905556677', telegramUsername: null },
        { id: uuid(706), companyId: DEALER_DELETED, phone: '+998906667788', telegramUsername: null },
        { id: uuid(707), companyId: DEALER_USER_COMPANY, phone: '+998907778899', telegramUsername: null },
      ],
    });

    await prisma.companyMember.createMany({
      data: [
        {
          id: uuid(801),
          companyId: STORE_A,
          userId: USER_STORE,
          roleId: ROLE_STORE,
          status: MemberStatus.active,
        },
        {
          id: uuid(802),
          companyId: STORE_B,
          userId: USER_OTHER,
          roleId: ROLE_STORE,
          status: MemberStatus.active,
        },
        {
          id: uuid(803),
          companyId: DEALER_USER_COMPANY,
          userId: USER_DEALER,
          roleId: ROLE_DEALER,
          status: MemberStatus.active,
        },
      ],
    });

    await prisma.product.createMany({
      data: [
        {
          id: P_VOL,
          nameUz: 'Coke',
          brand: 'Coca-Cola',
          category: 'Beverages',
          dimension: ProductDimension.volume,
          baseUnit: ProductBaseUnit.milliliter,
          baseQuantity: '1500',
          status: ProductStatus.active,
          updatedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
        {
          id: P_MASS,
          nameUz: 'Chocolate',
          brand: 'Sweet',
          category: 'Snacks',
          dimension: ProductDimension.mass,
          baseUnit: ProductBaseUnit.gram,
          baseQuantity: '100',
          status: ProductStatus.active,
          updatedAt: new Date('2026-12-02T00:00:00.000Z'),
        },
        {
          id: P_COUNT,
          nameUz: 'Napkin',
          brand: 'Clean',
          category: 'Home',
          dimension: ProductDimension.count,
          baseUnit: ProductBaseUnit.piece,
          baseQuantity: '1',
          status: ProductStatus.active,
          updatedAt: new Date('2026-12-03T00:00:00.000Z'),
        },
        {
          id: P_ARCHIVED,
          nameUz: 'Coke Archived',
          dimension: ProductDimension.volume,
          baseUnit: ProductBaseUnit.milliliter,
          baseQuantity: '1500',
          status: ProductStatus.archived,
        },
        {
          id: P_NO_OFFER,
          nameUz: 'No Offer Product',
          dimension: ProductDimension.count,
          baseUnit: ProductBaseUnit.piece,
          baseQuantity: '1',
          status: ProductStatus.active,
        },
      ],
    });
  });

  async function createOffer(input: {
    id?: string;
    companyId: string;
    productId: string;
    price: string;
    sellingUnit?: SellingUnit;
    packQuantity?: number | null;
    minOrderQty?: number;
    availabilityStatus?: AvailabilityStatus;
    priceValidUntil?: Date | null;
    lastConfirmedAt?: Date;
    status?: OfferStatus;
  }) {
    return prisma.dealerOffer.create({
      data: {
        id: input.id ?? uuid(900),
        companyId: input.companyId,
        productId: input.productId,
        price: input.price,
        currency: 'UZS',
        sellingUnit: input.sellingUnit ?? SellingUnit.piece,
        packQuantity: input.packQuantity ?? null,
        minOrderQty: input.minOrderQty ?? 1,
        availabilityStatus: input.availabilityStatus ?? AvailabilityStatus.in_stock,
        priceValidUntil: input.priceValidUntil ?? null,
        lastConfirmedAt: input.lastConfirmedAt ?? new Date(NOW.getTime() - 86_400_000),
        status: input.status ?? OfferStatus.active,
      },
    });
  }

  it('returns multiple dealers for one product and compares them by exact normalized price', async () => {
    const confirmedA = new Date(NOW.getTime() - 86_400_000);
    await createOffer({
      id: OFFER_A,
      companyId: DEALER_A,
      productId: P_VOL,
      price: '240000.00',
      sellingUnit: SellingUnit.box,
      packQuantity: 12,
      minOrderQty: 3,
      lastConfirmedAt: confirmedA,
    });
    await createOffer({
      id: OFFER_B,
      companyId: DEALER_B,
      productId: P_VOL,
      price: '21000.00',
      sellingUnit: SellingUnit.piece,
      minOrderQty: 1,
      lastConfirmedAt: new Date(NOW.getTime() - 2 * 86_400_000),
    });

    const search = await service.searchProducts(STORE_A, USER_STORE, { q: 'coke' });
    expect(search.meta).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
    expect(search.data).toHaveLength(1);
    expect(search.data[0]).toMatchObject({
      id: P_VOL,
      dealerCount: 2,
      comparisonBasis: 'per_liter',
      lowestNormalizedPrice: {
        amount: '13333.333333',
        currency: 'UZS',
        basis: 'per_liter',
      },
      mostRecentOfferConfirmation: confirmedA.toISOString(),
    });

    const ascending = await service.listProductOffers(STORE_A, P_VOL, USER_STORE, {});
    expect(ascending.meta).toEqual({ page: 1, limit: 20, total: 2, totalPages: 1 });
    expect(ascending.data.comparisonBasis).toBe('per_liter');
    expect(ascending.data.offers.map((offer) => offer.id)).toEqual([OFFER_A, OFFER_B]);
    expect(ascending.data.offers[0]).toMatchObject({
      id: OFFER_A,
      dealer: { companyId: DEALER_A, name: 'Dealer A', logoUrl: null },
      price: {
        amount: '240000.00',
        currency: 'UZS',
        sellingUnit: 'box',
        packQuantity: 12,
      },
      normalizedPrice: { amount: '13333.333333', currency: 'UZS', basis: 'per_liter' },
      minOrderQty: 3,
      availabilityStatus: 'in_stock',
      freshness: 'fresh',
      contactChannels: { phone: true, telegram: true },
    });
    expect(ascending.data.offers[1]).toMatchObject({
      id: OFFER_B,
      price: { amount: '21000.00', sellingUnit: 'piece', packQuantity: null },
      normalizedPrice: { amount: '14000.000000', basis: 'per_liter' },
      minOrderQty: 1,
      availabilityStatus: 'in_stock',
      freshness: 'fresh',
      contactChannels: { phone: true, telegram: false },
    });

    const descending = await service.listProductOffers(STORE_A, P_VOL, USER_STORE, {
      sort: 'price_desc',
    });
    expect(descending.data.offers.map((offer) => offer.id)).toEqual([OFFER_B, OFFER_A]);
  });

  it('matches PostgreSQL normalized price with Prisma.Decimal for all dimensions and units', async () => {
    await createOffer({
      id: OFFER_A,
      companyId: DEALER_A,
      productId: P_VOL,
      price: '240000.00',
      sellingUnit: SellingUnit.box,
      packQuantity: 12,
    });
    await createOffer({
      id: OFFER_B,
      companyId: DEALER_B,
      productId: P_VOL,
      price: '21000.00',
      sellingUnit: SellingUnit.piece,
    });
    await createOffer({
      id: OFFER_C,
      companyId: DEALER_A,
      productId: P_MASS,
      price: '100000.00',
      sellingUnit: SellingUnit.box,
      packQuantity: 24,
    });
    await createOffer({
      id: OFFER_D,
      companyId: DEALER_B,
      productId: P_MASS,
      price: '8000.00',
      sellingUnit: SellingUnit.piece,
    });
    await createOffer({
      id: OFFER_E,
      companyId: DEALER_A,
      productId: P_COUNT,
      price: '10000.00',
      sellingUnit: SellingUnit.box,
      packQuantity: 10,
    });
    await createOffer({
      id: OFFER_F,
      companyId: DEALER_B,
      productId: P_COUNT,
      price: '350.00',
      sellingUnit: SellingUnit.piece,
    });
    // Archived offer must not affect COUNT or rows.
    await createOffer({
      id: uuid(650),
      companyId: DEALER_A,
      productId: P_VOL,
      price: '1.00',
      status: OfferStatus.archived,
    });

    const cases = [
      {
        productId: P_VOL,
        dimension: 'volume',
        baseQuantity: '1500',
        expected: [
          { id: OFFER_A, price: '240000.00', unit: SellingUnit.box, pack: 12, basis: 'per_liter' },
          { id: OFFER_B, price: '21000.00', unit: SellingUnit.piece, pack: null, basis: 'per_liter' },
        ],
      },
      {
        productId: P_MASS,
        dimension: 'mass',
        baseQuantity: '100',
        expected: [
          { id: OFFER_C, price: '100000.00', unit: SellingUnit.box, pack: 24, basis: 'per_kg' },
          { id: OFFER_D, price: '8000.00', unit: SellingUnit.piece, pack: null, basis: 'per_kg' },
        ],
      },
      {
        productId: P_COUNT,
        dimension: 'count',
        baseQuantity: '1',
        expected: [
          { id: OFFER_F, price: '350.00', unit: SellingUnit.piece, pack: null, basis: 'per_piece' },
          { id: OFFER_E, price: '10000.00', unit: SellingUnit.box, pack: 10, basis: 'per_piece' },
        ],
      },
    ] as const;

    for (const testCase of cases) {
      const result = await service.listProductOffers(STORE_A, testCase.productId, USER_STORE, {});
      expect(result.meta.total).toBe(2);
      expect(result.data.comparisonBasis).toBe(testCase.expected[0]!.basis);
      const returnedById = new Map(
        result.data.offers.map((offer) => [offer.id, offer.normalizedPrice.amount]),
      );
      for (const row of testCase.expected) {
        const expected = calculateNormalizedPrice(
          new Prisma.Decimal(row.price),
          { dimension: testCase.dimension, baseQuantity: testCase.baseQuantity },
          row.unit,
          row.pack,
        );
        expect(expected.basis).toBe(row.basis);
        expect(returnedById.get(row.id)).toBe(expected.value);
      }
    }
  });

  it('shows only products with eligible offers and deterministic ordering', async () => {
    await createOffer({
      id: OFFER_A,
      companyId: DEALER_A,
      productId: P_VOL,
      price: '10000.00',
    });
    await createOffer({
      id: OFFER_B,
      companyId: DEALER_A,
      productId: P_MASS,
      price: '10000.00',
    });
    await createOffer({
      id: OFFER_C,
      companyId: DEALER_A,
      productId: P_ARCHIVED,
      price: '10000.00',
    });

    const defaultOrder = await service.searchProducts(STORE_A, USER_STORE, {});
    expect(defaultOrder.data.map((product) => product.id)).toEqual([P_MASS, P_VOL]);
    expect(defaultOrder.data.map((product) => product.id)).not.toContain(P_ARCHIVED);
    expect(defaultOrder.data.map((product) => product.id)).not.toContain(P_NO_OFFER);
    expect(defaultOrder.meta.total).toBe(2);

    const nameOrder = await service.searchProducts(STORE_A, USER_STORE, { sort: 'name' });
    expect(nameOrder.data.map((product) => product.nameUz)).toEqual(['Chocolate', 'Coke']);
  });

  it('orders search results by relevance tier with deterministic id tie-break', async () => {
    const extra = [
      { id: uuid(551), nameUz: 'Coke', updatedAt: new Date('2026-12-01T00:00:00.000Z') },
      { id: uuid(552), nameUz: 'Coke Zero', updatedAt: new Date('2026-12-01T00:00:00.000Z') },
      { id: uuid(553), nameUz: 'Cherry Coke', updatedAt: new Date('2026-12-01T00:00:00.000Z') },
    ];
    await prisma.product.createMany({
      data: extra.map((item) => ({
        id: item.id,
        nameUz: item.nameUz,
        dimension: ProductDimension.count,
        baseUnit: ProductBaseUnit.piece,
        baseQuantity: '1',
        status: ProductStatus.active,
        updatedAt: item.updatedAt,
      })),
    });
    await prisma.product.update({
      where: { id: P_VOL },
      data: { nameUz: 'Coke', updatedAt: new Date('2026-12-01T00:00:00.000Z') },
    });
    const productIds = [P_VOL, uuid(551), uuid(552), uuid(553)];
    let offerNumber = 610;
    for (const productId of productIds) {
      await createOffer({
        id: uuid(offerNumber++),
        companyId: DEALER_A,
        productId,
        price: '1000.00',
      });
    }

    const result = await service.searchProducts(STORE_A, USER_STORE, { q: 'Coke' });
    const ids = result.data.map((product) => product.id);
    expect(ids.slice(0, 2).sort()).toEqual([P_VOL, uuid(551)].sort());
    expect(ids[2]).toBe(uuid(552));
    expect(ids[3]).toBe(uuid(553));
  });

  it('excludes region mismatch, unverified, suspended, deleted, missing profile, and archived offers', async () => {
    await createOffer({ id: OFFER_A, companyId: DEALER_REGION_B, productId: P_VOL, price: '1000.00' });
    await createOffer({ id: OFFER_B, companyId: DEALER_UNVERIFIED, productId: P_VOL, price: '1000.00' });
    await createOffer({ id: OFFER_C, companyId: DEALER_SUSPENDED, productId: P_VOL, price: '1000.00' });
    await createOffer({ id: OFFER_D, companyId: DEALER_DELETED, productId: P_VOL, price: '1000.00' });
    await createOffer({ id: OFFER_E, companyId: DEALER_NO_PROFILE, productId: P_VOL, price: '1000.00' });
    await createOffer({
      id: OFFER_F,
      companyId: DEALER_A,
      productId: P_VOL,
      price: '1000.00',
      status: OfferStatus.archived,
    });

    const emptySearch = await service.searchProducts(STORE_A, USER_STORE, {});
    expect(emptySearch.data).toHaveLength(0);
    expect(emptySearch.meta.total).toBe(0);

    const emptyOffers = await service.listProductOffers(STORE_A, P_VOL, USER_STORE, {});
    expect(emptyOffers.data.offers).toHaveLength(0);
    expect(emptyOffers.meta.total).toBe(0);

    await createOffer({ id: uuid(660), companyId: DEALER_A, productId: P_VOL, price: '1000.00' });
    const search = await service.searchProducts(STORE_A, USER_STORE, {});
    expect(search.data).toHaveLength(1);
    expect(search.data[0]!.dealerCount).toBe(1);
    expect(search.meta.total).toBe(1);
    const offers = await service.listProductOffers(STORE_A, P_VOL, USER_STORE, {});
    expect(offers.meta.total).toBe(1);
    expect(offers.data.offers).toHaveLength(1);
  });

  it('keeps out-of-stock and stale offers visible and excludes 15+ day offers', async () => {
    await createOffer({
      id: OFFER_A,
      companyId: DEALER_A,
      productId: P_VOL,
      price: '1000.00',
      availabilityStatus: AvailabilityStatus.out_of_stock,
      lastConfirmedAt: new Date(NOW.getTime() - 10 * 86_400_000),
    });
    await createOffer({
      id: OFFER_B,
      companyId: DEALER_B,
      productId: P_VOL,
      price: '900.00',
      lastConfirmedAt: new Date(NOW.getTime() - 14 * 86_400_000 - 23 * 3_600_000),
    });

    const twoEligible = await service.listProductOffers(STORE_A, P_VOL, USER_STORE, {});
    expect(twoEligible.meta.total).toBe(2);
    expect(twoEligible.data.offers.map((offer) => offer.id)).toEqual([OFFER_B, OFFER_A]);
    expect(twoEligible.data.offers.find((offer) => offer.id === OFFER_A)).toMatchObject({
      availabilityStatus: 'out_of_stock',
      freshness: 'stale',
    });

    await prisma.dealerOffer.update({
      where: { id: OFFER_B },
      data: { lastConfirmedAt: new Date(NOW.getTime() - 15 * 86_400_000) },
    });

    const onlyA = await service.listProductOffers(STORE_A, P_VOL, USER_STORE, {});
    expect(onlyA.meta.total).toBe(1);
    expect(onlyA.data.offers.map((offer) => offer.id)).toEqual([OFFER_A]);
    const search = await service.searchProducts(STORE_A, USER_STORE, {});
    expect(search.data[0]!.dealerCount).toBe(1);
  });

  it('uses inclusive priceValidUntil dates in Asia/Tashkent timezone', async () => {
    await createOffer({
      id: OFFER_A,
      companyId: DEALER_A,
      productId: P_VOL,
      price: '1000.00',
      priceValidUntil: new Date('2026-12-21T00:00:00.000Z'),
    });
    await createOffer({
      id: OFFER_B,
      companyId: DEALER_B,
      productId: P_VOL,
      price: '900.00',
      priceValidUntil: new Date('2026-12-22T00:00:00.000Z'),
    });

    const sameLocalDay = await service.listProductOffers(STORE_A, P_VOL, USER_STORE, {});
    expect(sameLocalDay.meta.total).toBe(2);
    expect(sameLocalDay.data.offers.map((offer) => offer.id)).toEqual([OFFER_B, OFFER_A]);
    expect(sameLocalDay.data.offers.map((offer) => offer.priceValidUntil)).toEqual([
      '2026-12-22',
      '2026-12-21',
    ]);

    const nextLocalDayService = new StoreSearchService(resolver, repository, () => NOW_NEXT_TASHKENT_DAY);
    const nextLocalDay = await nextLocalDayService.listProductOffers(STORE_A, P_VOL, USER_STORE, {});
    expect(nextLocalDay.meta.total).toBe(1);
    expect(nextLocalDay.data.offers[0]!.id).toBe(OFFER_B);
    expect(nextLocalDay.data.offers[0]!.priceValidUntil).toBe('2026-12-22');
  });

  it('never exposes raw dealer contact details or internal company fields', async () => {
    await createOffer({
      id: OFFER_A,
      companyId: DEALER_A,
      productId: P_VOL,
      price: '1000.00',
    });

    const search = await service.searchProducts(STORE_A, USER_STORE, {});
    const offers = await service.listProductOffers(STORE_A, P_VOL, USER_STORE, {});
    const serialized = JSON.stringify({ search, offers });

    expect(serialized).not.toContain('998901112233');
    expect(serialized).not.toContain('secret_dealer_tg');
    expect(serialized).not.toContain('primaryUserId');
    expect(serialized).not.toContain('legalAddress');
    expect(serialized).not.toContain('createdBy');
    expect(serialized).not.toContain('updatedBy');
    expect(offers.data.offers[0]!.dealer).toEqual({
      companyId: DEALER_A,
      name: 'Dealer A',
      logoUrl: null,
    });
    expect(offers.data.offers[0]!.contactChannels).toEqual({
      phone: true,
      telegram: true,
    });
  });

  it('rejects a dealer user and enforces membership in both resolver and SQL', async () => {
    await createOffer({
      id: OFFER_A,
      companyId: DEALER_A,
      productId: P_VOL,
      price: '1000.00',
    });

    await expect(
      service.searchProducts(DEALER_USER_COMPANY, USER_DEALER, {}),
    ).rejects.toBeTruthy();
    await expect(
      service.listProductOffers(DEALER_USER_COMPANY, P_VOL, USER_DEALER, {}),
    ).rejects.toBeTruthy();

    const directService = await repository.searchProducts({
      userId: USER_DEALER,
      companyId: DEALER_USER_COMPANY,
      now: NOW,
      q: null,
      brand: null,
      category: null,
      barcode: null,
      sort: 'relevance',
      page: 1,
      limit: 20,
    });
    expect(directService.total).toBe(0);
    expect(directService.items).toHaveLength(0);
  });

  it('isolates companies and re-checks active membership in search SQL', async () => {
    await createOffer({
      id: OFFER_A,
      companyId: DEALER_A,
      productId: P_VOL,
      price: '1000.00',
    });
    await createOffer({
      id: OFFER_B,
      companyId: DEALER_REGION_B,
      productId: P_VOL,
      price: '2000.00',
    });

    await expect(service.searchProducts(STORE_B, USER_STORE, {})).rejects.toBeTruthy();
    const sqlWithoutMembership = await repository.searchProducts({
      userId: USER_STORE,
      companyId: STORE_B,
      now: NOW,
      q: null,
      brand: null,
      category: null,
      barcode: null,
      sort: 'relevance',
      page: 1,
      limit: 20,
    });
    expect(sqlWithoutMembership.total).toBe(0);

    await prisma.companyMember.create({
      data: {
        id: uuid(804),
        companyId: STORE_B,
        userId: USER_STORE,
        roleId: ROLE_STORE,
        status: MemberStatus.active,
      },
    });

    const storeA = await service.listProductOffers(STORE_A, P_VOL, USER_STORE, {});
    const storeB = await service.listProductOffers(STORE_B, P_VOL, USER_STORE, {});
    expect(storeA.data.offers.map((offer) => offer.id)).toEqual([OFFER_A]);
    expect(storeB.data.offers.map((offer) => offer.id)).toEqual([OFFER_B]);

    await prisma.companyMember.update({
      where: { companyId_userId: { companyId: STORE_A, userId: USER_STORE } },
      data: { status: MemberStatus.removed },
    });

    await expect(service.searchProducts(STORE_A, USER_STORE, {})).rejects.toBeTruthy();
    const sqlAfterRemoval = await repository.searchProducts({
      userId: USER_STORE,
      companyId: STORE_A,
      now: NOW,
      q: null,
      brand: null,
      category: null,
      barcode: null,
      sort: 'relevance',
      page: 1,
      limit: 20,
    });
    expect(sqlAfterRemoval.total).toBe(0);
    expect(sqlAfterRemoval.items).toHaveLength(0);
  });

  it('returns 404 for missing or archived products', async () => {
    await expect(
      service.listProductOffers(STORE_A, P_ARCHIVED, USER_STORE, {}),
    ).rejects.toBeTruthy();
    await expect(
      service.listProductOffers(STORE_A, uuid(999), USER_STORE, {}),
    ).rejects.toBeTruthy();
  });

  it('supports bounded pagination and deterministic offer id tie-break', async () => {
    await createOffer({ id: OFFER_B, companyId: DEALER_A, productId: P_COUNT, price: '500.00' });
    await createOffer({ id: OFFER_A, companyId: DEALER_B, productId: P_COUNT, price: '500.00' });

    const page1 = await service.listProductOffers(STORE_A, P_COUNT, USER_STORE, {
      page: 1,
      limit: 1,
    });
    expect(page1.meta).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });
    expect(page1.data.offers[0]!.id).toBe(OFFER_A);

    const page2 = await service.listProductOffers(STORE_A, P_COUNT, USER_STORE, {
      page: 2,
      limit: 1,
    });
    expect(page2.data.offers[0]!.id).toBe(OFFER_B);

    const desc = await service.listProductOffers(STORE_A, P_COUNT, USER_STORE, {
      sort: 'price_desc',
    });
    expect(desc.data.offers.map((offer) => offer.id)).toEqual([OFFER_A, OFFER_B]);
  });

  it('authorizes search:read only with an explicit role-permission fixture', async () => {
    const resolution = new AuthorizationResolutionService(prisma as never);

    const before = await resolution.resolvePermissionCodes(USER_STORE, STORE_A, NOW);
    expect(before).not.toContain('search:read');

    await prisma.permission.create({
      data: { id: PERMISSION_SEARCH, code: 'search:read', description: 'Use search and filters' },
    });
    await prisma.rolePermission.create({
      data: { roleId: ROLE_STORE, permissionId: PERMISSION_SEARCH },
    });

    const after = await resolution.resolvePermissionCodes(USER_STORE, STORE_A, NOW);
    expect(after).toContain('search:read');
  });
});
