import 'reflect-metadata';

import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { describe, beforeAll, afterAll, beforeEach, it, expect, vi } from 'vitest';
import {
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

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
import { AuthorizationResolutionService } from '../companies/authorization-resolution.service.js';
import { CompaniesRepository } from '../companies/companies.repository.js';
import { CompaniesService } from '../companies/companies.service.js';
import { CompanyMembersRepository } from '../company-members/company-members.repository.js';
import { CompanyMembersService } from '../company-members/company-members.service.js';
import { DealerOffersRepository } from '../dealer-offers/dealer-offers.repository.js';
import { DealerOffersService } from '../dealer-offers/dealer-offers.service.js';
import { StoreContextResolver } from '../store-search/store-context.resolver.js';
import { ContactEventsRepository } from './contact-events.repository.js';
import { ContactEventsService } from './contact-events.service.js';
import { ContactRateLimiter } from './contact-rate-limiter.js';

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
const REGION_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const USER_STORE = uuid(101);
const USER_SECOND = uuid(102);
const USER_OTHER = uuid(103);
const USER_DEALER = uuid(104);

const STORE_A = uuid(201);
const STORE_B = uuid(202);
const DEALER_A = uuid(301);
const DEALER_REGION_B = uuid(302);
const DEALER_UNVERIFIED = uuid(303);
const DEALER_SUSPENDED = uuid(304);
const DEALER_DELETED = uuid(305);
const DEALER_NO_PROFILE = uuid(306);

const ROLE_STORE = uuid(401);
const ROLE_DEALER = uuid(402);
const PERMISSION_CONTACT = uuid(403);

const PRODUCT_VOL = uuid(501);
const PRODUCT_ARCHIVED = uuid(502);

const OFFER_A = uuid(601);
const OFFER_REGION_B = uuid(602);
const OFFER_UNVERIFIED = uuid(603);
const OFFER_SUSPENDED = uuid(604);
const OFFER_DELETED = uuid(605);
const OFFER_NO_PROFILE = uuid(606);
const OFFER_PRODUCT_ARCHIVED = uuid(607);

describe('Contact initiation PostgreSQL integration', () => {
  let prisma: PrismaClient;
  let resolver: StoreContextResolver;
  let repository: ContactEventsRepository;
  let service: ContactEventsService;

  beforeAll(async () => {
    prisma = makeClient();
    resolver = new StoreContextResolver(prisma as never);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    repository = new ContactEventsRepository(prisma as never);
    service = new ContactEventsService(
      resolver,
      repository,
      new ContactRateLimiter(() => NOW),
      () => NOW,
    );

    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "contact_events", "dealer_offers", "products", "dealers", "company_members", "companies", "users", "permissions", "roles", "role_permissions" CASCADE',
    );

    await prisma.user.createMany({
      data: [
        { id: USER_STORE, phone: '+998900000101', fullName: 'Store Owner', status: 'active' },
        { id: USER_SECOND, phone: '+998900000102', fullName: 'Store Member', status: 'active' },
        { id: USER_OTHER, phone: '+998900000103', fullName: 'Other Store', status: 'active' },
        { id: USER_DEALER, phone: '+998900000104', fullName: 'Dealer Owner', status: 'active' },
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
          stir: '904000001',
        },
        {
          id: DEALER_REGION_B,
          type: CompanyType.dealer,
          name: 'Dealer Region B',
          status: CompanyStatus.verified,
          primaryUserId: USER_DEALER,
          regionId: REGION_B,
          stir: '904000002',
        },
        {
          id: DEALER_UNVERIFIED,
          type: CompanyType.dealer,
          name: 'Dealer Unverified',
          status: CompanyStatus.pending,
          primaryUserId: USER_DEALER,
          regionId: REGION_A,
          stir: '904000003',
        },
        {
          id: DEALER_SUSPENDED,
          type: CompanyType.dealer,
          name: 'Dealer Suspended',
          status: CompanyStatus.suspended,
          primaryUserId: USER_DEALER,
          regionId: REGION_A,
          stir: '904000004',
        },
        {
          id: DEALER_DELETED,
          type: CompanyType.dealer,
          name: 'Dealer Deleted',
          status: CompanyStatus.verified,
          primaryUserId: USER_DEALER,
          regionId: REGION_A,
          deletedAt: NOW,
          stir: '904000005',
        },
        {
          id: DEALER_NO_PROFILE,
          type: CompanyType.dealer,
          name: 'Dealer No Profile',
          status: CompanyStatus.verified,
          primaryUserId: USER_DEALER,
          regionId: REGION_A,
          stir: '904000006',
        },
      ],
    });

    await prisma.dealer.createMany({
      data: [
        {
          id: uuid(701),
          companyId: DEALER_A,
          phone: '+998901112233',
          telegramUsername: 'dealer_tg',
        },
        { id: uuid(702), companyId: DEALER_REGION_B, phone: '+998902223344', telegramUsername: null },
        { id: uuid(703), companyId: DEALER_UNVERIFIED, phone: '+998903334455', telegramUsername: null },
        { id: uuid(704), companyId: DEALER_SUSPENDED, phone: '+998904445566', telegramUsername: null },
        { id: uuid(705), companyId: DEALER_DELETED, phone: '+998905556677', telegramUsername: null },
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
          companyId: STORE_A,
          userId: USER_SECOND,
          roleId: ROLE_STORE,
          status: MemberStatus.active,
        },
        {
          id: uuid(803),
          companyId: STORE_B,
          userId: USER_OTHER,
          roleId: ROLE_STORE,
          status: MemberStatus.active,
        },
        {
          id: uuid(804),
          companyId: DEALER_A,
          userId: USER_DEALER,
          roleId: ROLE_DEALER,
          status: MemberStatus.active,
        },
      ],
    });

    await prisma.product.createMany({
      data: [
        {
          id: PRODUCT_VOL,
          nameUz: 'Coke',
          dimension: ProductDimension.volume,
          baseUnit: ProductBaseUnit.milliliter,
          baseQuantity: '1500',
          status: ProductStatus.active,
        },
        {
          id: PRODUCT_ARCHIVED,
          nameUz: 'Archived Product',
          dimension: ProductDimension.count,
          baseUnit: ProductBaseUnit.piece,
          baseQuantity: '1',
          status: ProductStatus.archived,
        },
      ],
    });

    await createOffer({
      id: OFFER_A,
      companyId: DEALER_A,
      productId: PRODUCT_VOL,
      price: '10000.00',
    });
  });

  async function createOffer(input: {
    id: string;
    companyId: string;
    productId: string;
    price: string;
    availabilityStatus?: AvailabilityStatus;
    priceValidUntil?: Date | null;
    lastConfirmedAt?: Date;
    status?: OfferStatus;
  }) {
    return prisma.dealerOffer.create({
      data: {
        id: input.id,
        companyId: input.companyId,
        productId: input.productId,
        price: input.price,
        currency: 'UZS',
        sellingUnit: SellingUnit.piece,
        packQuantity: null,
        minOrderQty: 1,
        availabilityStatus: input.availabilityStatus ?? AvailabilityStatus.in_stock,
        priceValidUntil: input.priceValidUntil ?? null,
        lastConfirmedAt: input.lastConfirmedAt ?? new Date(NOW.getTime() - 86_400_000),
        status: input.status ?? OfferStatus.active,
      },
    });
  }

  async function waitForBlockedQuery(nameA: string, nameB: string): Promise<void> {
    const deadline = Date.now() + 10_000;
    const patternA = `%${nameA}%`;
    const patternB = `%${nameB}%`;
    while (Date.now() < deadline) {
      const rows = await prisma.$queryRaw<Array<{ count: number }>>`
        SELECT COUNT(*)::int AS "count"
        FROM pg_stat_activity
        WHERE datname = current_database()
          AND wait_event_type = 'Lock'
          AND query ILIKE ${patternA}
          AND query ILIKE ${patternB}
      `;
      if ((rows[0]?.count ?? 0) > 0) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`Timed out waiting for blocked query: ${nameA} / ${nameB}`);
  }

  it('creates a phone contact event and returns only the private response fields', async () => {
    const result = await service.createContact(STORE_A, OFFER_A, USER_STORE, {
      channel: 'phone',
    });

    expect(result.data).toMatchObject({
      offerId: OFFER_A,
      channel: 'phone',
      destination: '+998901112233',
      occurredAt: NOW.toISOString(),
    });
    expect(result.data.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(Object.keys(result.data).sort()).toEqual([
      'channel',
      'destination',
      'id',
      'occurredAt',
      'offerId',
    ]);
    expect(JSON.stringify(result)).not.toContain('dealer_tg');
    expect(JSON.stringify(result)).not.toContain(DEALER_A);
    expect(JSON.stringify(result)).not.toContain(PRODUCT_VOL);

    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT * FROM "contact_events"
    `;
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]!).sort()).toEqual([
      'channel',
      'id',
      'occurred_at',
      'offer_id',
      'store_company_id',
      'store_user_id',
    ]);
    expect(rows[0]).toMatchObject({
      id: result.data.id,
      store_user_id: USER_STORE,
      store_company_id: STORE_A,
      offer_id: OFFER_A,
      channel: 'phone',
    });
    expect((rows[0]!['occurred_at'] as Date).toISOString()).toBe(NOW.toISOString());
    expect(JSON.stringify(rows)).not.toContain('998901112233');
  });

  it('creates a Telegram contact event with the dealer username destination', async () => {
    const result = await service.createContact(STORE_A, OFFER_A, USER_STORE, {
      channel: 'telegram',
    });

    expect(result.data.channel).toBe('telegram');
    expect(result.data.destination).toBe('dealer_tg');
    expect(JSON.stringify(result)).not.toContain('+998901112233');
    const event = await prisma.contactEvent.findUnique({
      where: { id: result.data.id },
    });
    expect(event).toMatchObject({
      storeUserId: USER_STORE,
      storeCompanyId: STORE_A,
      offerId: OFFER_A,
      channel: 'telegram',
    });
  });

  it('uses the authenticated user and resolved store company, not client values', async () => {
    const result = await service.createContact(STORE_A, OFFER_A, USER_SECOND, {
      channel: 'phone',
    });
    const event = await prisma.contactEvent.findUnique({
      where: { id: result.data.id },
    });
    expect(event?.storeUserId).toBe(USER_SECOND);
    expect(event?.storeCompanyId).toBe(STORE_A);
  });

  it('rejects a missing or invalid channel as a validation error', async () => {
    await expect(
      service.createContact(STORE_A, OFFER_A, USER_STORE, { channel: 'sms' as never }),
    ).rejects.toMatchObject({ status: 400 });
    expect(await prisma.contactEvent.count()).toBe(0);
  });

  it('rejects archived offers and creates no event', async () => {
    await prisma.dealerOffer.update({
      where: { id: OFFER_A },
      data: { status: OfferStatus.archived },
    });
    await expect(
      service.createContact(STORE_A, OFFER_A, USER_STORE, { channel: 'phone' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await prisma.contactEvent.count()).toBe(0);
  });

  it('rejects expired offers using the Asia/Tashkent calendar day', async () => {
    await prisma.dealerOffer.update({
      where: { id: OFFER_A },
      data: { priceValidUntil: new Date('2026-12-20T00:00:00.000Z') },
    });
    await expect(
      service.createContact(STORE_A, OFFER_A, USER_STORE, { channel: 'phone' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await prisma.contactEvent.count()).toBe(0);
  });

  it('accepts an offer that expires on the current Asia/Tashkent day', async () => {
    await prisma.dealerOffer.update({
      where: { id: OFFER_A },
      data: { priceValidUntil: new Date('2026-12-21T00:00:00.000Z') },
    });
    const result = await service.createContact(STORE_A, OFFER_A, USER_STORE, {
      channel: 'phone',
    });
    expect(result.data.offerId).toBe(OFFER_A);
  });

  it('rejects an unverified dealer', async () => {
    await createOffer({
      id: OFFER_UNVERIFIED,
      companyId: DEALER_UNVERIFIED,
      productId: PRODUCT_VOL,
      price: '10000.00',
    });
    await expect(
      service.createContact(STORE_A, OFFER_UNVERIFIED, USER_STORE, { channel: 'phone' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await prisma.contactEvent.count()).toBe(0);
  });

  it('rejects a region-mismatched dealer', async () => {
    await createOffer({
      id: OFFER_REGION_B,
      companyId: DEALER_REGION_B,
      productId: PRODUCT_VOL,
      price: '10000.00',
    });
    await expect(
      service.createContact(STORE_A, OFFER_REGION_B, USER_STORE, { channel: 'phone' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await prisma.contactEvent.count()).toBe(0);
  });

  it('rejects suspended dealer, deleted dealer, missing profile, archived product and stale offers', async () => {
    await createOffer({
      id: OFFER_SUSPENDED,
      companyId: DEALER_SUSPENDED,
      productId: PRODUCT_VOL,
      price: '10000.00',
    });
    await createOffer({
      id: OFFER_DELETED,
      companyId: DEALER_DELETED,
      productId: PRODUCT_VOL,
      price: '10000.00',
    });
    await createOffer({
      id: OFFER_NO_PROFILE,
      companyId: DEALER_NO_PROFILE,
      productId: PRODUCT_VOL,
      price: '10000.00',
    });
    await createOffer({
      id: OFFER_PRODUCT_ARCHIVED,
      companyId: DEALER_A,
      productId: PRODUCT_ARCHIVED,
      price: '10000.00',
    });

    for (const offerId of [
      OFFER_SUSPENDED,
      OFFER_DELETED,
      OFFER_NO_PROFILE,
      OFFER_PRODUCT_ARCHIVED,
    ]) {
      await expect(
        service.createContact(STORE_A, offerId, USER_STORE, { channel: 'phone' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    }

    await prisma.dealerOffer.update({
      where: { id: OFFER_A },
      data: { lastConfirmedAt: new Date(NOW.getTime() - 15 * 86_400_000) },
    });
    await expect(
      service.createContact(STORE_A, OFFER_A, USER_STORE, { channel: 'phone' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(await prisma.contactEvent.count()).toBe(0);
  });

  it('keeps out-of-stock offers contactable', async () => {
    await prisma.dealerOffer.update({
      where: { id: OFFER_A },
      data: { availabilityStatus: AvailabilityStatus.out_of_stock },
    });
    const result = await service.createContact(STORE_A, OFFER_A, USER_STORE, {
      channel: 'phone',
    });
    expect(result.data.offerId).toBe(OFFER_A);
    expect(await prisma.contactEvent.count()).toBe(1);
  });

  it('does not create an event when the requested channel is unavailable', async () => {
    await prisma.dealer.update({
      where: { companyId: DEALER_A },
      data: { phone: null, telegramUsername: null },
    });

    await expect(
      service.createContact(STORE_A, OFFER_A, USER_STORE, { channel: 'phone' }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    await expect(
      service.createContact(STORE_A, OFFER_A, USER_STORE, { channel: 'telegram' }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(await prisma.contactEvent.count()).toBe(0);
  });

  it('rolls back the ContactEvent when persistence fails after validation', async () => {
    const originalCreate = repository.createContactEvent.bind(repository);
    let attempts = 0;
    repository.createContactEvent = async (tx, data) => {
      attempts += 1;
      await originalCreate(tx, data);
      throw new Error('simulated failure before commit');
    };

    await expect(
      service.createContact(STORE_A, OFFER_A, USER_STORE, { channel: 'phone' }),
    ).rejects.toThrow('simulated failure before commit');
    expect(attempts).toBe(1);
    expect(await prisma.contactEvent.count()).toBe(0);
    repository.createContactEvent = originalCreate;
  });

  it('serializes offer archival that starts after contact locks the dealer company', async () => {
    const dealerOffersRepository = new DealerOffersRepository(prisma as never);
    const dealerOffersService = new DealerOffersService(
      dealerOffersRepository,
      { record: vi.fn().mockResolvedValue({}) } as never,
      () => NOW,
    );

    const originalLockOffer = repository.lockOffer.bind(repository);
    let contactLocked!: () => void;
    const contactLockedPromise = new Promise<void>((resolve) => {
      contactLocked = resolve;
    });
    let releaseContact!: () => void;
    const contactGate = new Promise<void>((resolve) => {
      releaseContact = resolve;
    });
    repository.lockOffer = async (tx, id) => {
      const locked = await originalLockOffer(tx, id);
      contactLocked();
      await contactGate;
      return locked;
    };

    try {
      const contactPromise = service.createContact(STORE_A, OFFER_A, USER_STORE, {
        channel: 'phone',
      });
      await contactLockedPromise;

      let archiveSettled = false;
      const archivePromise = dealerOffersService
        .archiveOffer(DEALER_A, OFFER_A, USER_DEALER)
        .finally(() => {
          archiveSettled = true;
        });

      await waitForBlockedQuery('FROM "companies"', 'FOR UPDATE');
      expect(archiveSettled).toBe(false);

      releaseContact();
      const contact = await contactPromise;
      const archived = await archivePromise;
      expect(contact.data.offerId).toBe(OFFER_A);
      expect(archived.data.status).toBe('archived');
      expect(await prisma.contactEvent.count()).toBe(1);
    } finally {
      releaseContact();
      repository.lockOffer = originalLockOffer;
    }
  });

  it('rejects contact when offer archival acquires the dealer company lock first', async () => {
    const dealerOffersRepository = new DealerOffersRepository(prisma as never);
    const dealerOffersService = new DealerOffersService(
      dealerOffersRepository,
      { record: vi.fn().mockResolvedValue({}) } as never,
      () => NOW,
    );

    const originalLockCompany = dealerOffersRepository.lockCompany.bind(
      dealerOffersRepository,
    );
    let archiveLocked!: () => void;
    const archiveLockedPromise = new Promise<void>((resolve) => {
      archiveLocked = resolve;
    });
    let releaseArchive!: () => void;
    const archiveGate = new Promise<void>((resolve) => {
      releaseArchive = resolve;
    });
    dealerOffersRepository.lockCompany = async (tx, id) => {
      const company = await originalLockCompany(tx, id);
      archiveLocked();
      await archiveGate;
      return company;
    };

    try {
      const archivePromise = dealerOffersService.archiveOffer(
        DEALER_A,
        OFFER_A,
        USER_DEALER,
      );
      await archiveLockedPromise;

      const contactPromise = service.createContact(STORE_A, OFFER_A, USER_STORE, {
        channel: 'phone',
      });

      await waitForBlockedQuery('FROM "companies"', 'FOR SHARE');
      releaseArchive();

      const archived = await archivePromise;
      expect(archived.data.status).toBe('archived');
      await expect(contactPromise).rejects.toBeInstanceOf(NotFoundException);
      expect(await prisma.contactEvent.count()).toBe(0);
    } finally {
      releaseArchive();
      dealerOffersRepository.lockCompany = originalLockCompany;
    }
  });

  it('serializes dealer suspension that starts during an in-flight contact', async () => {
    const originalLockOffer = repository.lockOffer.bind(repository);
    let contactLocked!: () => void;
    const contactLockedPromise = new Promise<void>((resolve) => {
      contactLocked = resolve;
    });
    let releaseContact!: () => void;
    const contactGate = new Promise<void>((resolve) => {
      releaseContact = resolve;
    });
    repository.lockOffer = async (tx, id) => {
      const locked = await originalLockOffer(tx, id);
      contactLocked();
      await contactGate;
      return locked;
    };

    try {
      const contactPromise = service.createContact(STORE_A, OFFER_A, USER_STORE, {
        channel: 'phone',
      });
      await contactLockedPromise;

      let suspensionSettled = false;
      const suspensionPromise = prisma.company
        .update({
          where: { id: DEALER_A },
          data: { status: CompanyStatus.suspended },
        })
        .finally(() => {
          suspensionSettled = true;
        });

      await waitForBlockedQuery('UPDATE', 'companies');
      expect(suspensionSettled).toBe(false);

      releaseContact();
      const contact = await contactPromise;
      expect(contact.data.offerId).toBe(OFFER_A);
      await suspensionPromise;

      const company = await prisma.company.findUnique({ where: { id: DEALER_A } });
      expect(company?.status).toBe(CompanyStatus.suspended);
      expect(await prisma.contactEvent.count()).toBe(1);
    } finally {
      releaseContact();
      repository.lockOffer = originalLockOffer;
    }
  });

  it('fails closed when membership revocation commits while contact waits for the membership lock', async () => {
    const companyMembersRepository = new CompanyMembersRepository(prisma as never);
    const companiesService = new CompaniesService(
      new CompaniesRepository(prisma as never) as never,
    );

    let revokeLocked!: () => void;
    const revokeLockedPromise = new Promise<void>((resolve) => {
      revokeLocked = resolve;
    });
    let releaseRevoke!: () => void;
    const revokeGate = new Promise<void>((resolve) => {
      releaseRevoke = resolve;
    });
    const cleanup = {
      revokeCompanyScopedGrants: vi.fn(async () => {
        revokeLocked();
        await revokeGate;
      }),
    };
    const membersService = new CompanyMembersService(
      companyMembersRepository as never,
      companiesService as never,
      cleanup as never,
      { authorize: async () => ({ allowed: true }) } as never,
    );

    try {
      const revokePromise = membersService.revokeMembership(
        STORE_A,
        USER_SECOND,
        USER_STORE,
      );
      await revokeLockedPromise;

      const contactPromise = service.createContact(STORE_A, OFFER_A, USER_SECOND, {
        channel: 'phone',
      });
      await waitForBlockedQuery('company_members', 'FOR UPDATE');

      releaseRevoke();
      const revoked = await revokePromise;
      expect(revoked.status).toBe(MemberStatus.removed);
      await expect(contactPromise).rejects.toBeInstanceOf(ForbiddenException);
      expect(await prisma.contactEvent.count()).toBe(0);
    } finally {
      releaseRevoke();
    }
  });

  it('enforces ContactEvent foreign-key RESTRICT behavior for user, store company and offer', async () => {
    const result = await service.createContact(STORE_A, OFFER_A, USER_SECOND, {
      channel: 'phone',
    });

    await expect(prisma.dealerOffer.delete({ where: { id: OFFER_A } })).rejects.toBeTruthy();

    await prisma.companyMember.deleteMany({
      where: { userId: USER_SECOND },
    });
    await expect(prisma.user.delete({ where: { id: USER_SECOND } })).rejects.toBeTruthy();

    await prisma.companyMember.deleteMany({
      where: { companyId: STORE_A },
    });
    await expect(prisma.company.delete({ where: { id: STORE_A } })).rejects.toBeTruthy();

    const event = await prisma.contactEvent.findUnique({
      where: { id: result.data.id },
    });
    expect(event).not.toBeNull();
    expect(await prisma.contactEvent.count()).toBe(1);
  });

  it('isolates companies and prevents cross-region contact', async () => {
    await expect(
      service.createContact(STORE_B, OFFER_A, USER_STORE, { channel: 'phone' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.createContact(STORE_A, OFFER_A, USER_OTHER, { channel: 'phone' }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await prisma.companyMember.create({
      data: {
        id: uuid(805),
        companyId: STORE_B,
        userId: USER_STORE,
        roleId: ROLE_STORE,
        status: MemberStatus.active,
      },
    });
    await expect(
      service.createContact(STORE_B, OFFER_A, USER_STORE, { channel: 'phone' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(await prisma.contactEvent.count()).toBe(0);
  });

  it('keeps historical ContactEvent rows unchanged and append-only after offer archival', async () => {
    const result = await service.createContact(STORE_A, OFFER_A, USER_STORE, {
      channel: 'phone',
    });
    const before = await prisma.contactEvent.findUnique({ where: { id: result.data.id } });

    await prisma.dealerOffer.update({
      where: { id: OFFER_A },
      data: { status: OfferStatus.archived },
    });

    const after = await prisma.contactEvent.findUnique({ where: { id: result.data.id } });
    expect(after).toEqual(before);

    await expect(
      service.createContact(STORE_A, OFFER_A, USER_STORE, { channel: 'phone' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await prisma.contactEvent.count()).toBe(1);

    const repositoryMethods = repository as unknown as Record<string, unknown>;
    expect(repositoryMethods['updateContactEvent']).toBeUndefined();
    expect(repositoryMethods['deleteContactEvent']).toBeUndefined();
  });

  it('authorizes contact:create only with an explicit role-permission fixture', async () => {
    const resolution = new AuthorizationResolutionService(prisma as never);

    const before = await resolution.resolvePermissionCodes(USER_STORE, STORE_A, NOW);
    expect(before).not.toContain('contact:create');

    await prisma.permission.create({
      data: {
        id: PERMISSION_CONTACT,
        code: 'contact:create',
        description: 'Record contact events',
      },
    });
    await prisma.rolePermission.create({
      data: { roleId: ROLE_STORE, permissionId: PERMISSION_CONTACT },
    });

    const after = await resolution.resolvePermissionCodes(USER_STORE, STORE_A, NOW);
    expect(after).toContain('contact:create');
  });
});
