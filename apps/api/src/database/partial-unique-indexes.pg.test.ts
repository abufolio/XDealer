import { describe, beforeAll, afterAll, beforeEach, it, expect } from 'vitest';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient, UserStatus } from '../generated/prisma/client.js';

const DATABASE_URL = process.env.DATABASE_URL ?? '';
if (DATABASE_URL.length === 0) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

function makeClient(): PrismaClient {
  const pool = new Pool({ connectionString: DATABASE_URL, max: 4 });
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

type IndexRow = { indexname: string; tablename: string; indexdef: string };

type DriverAdapterMeta = {
  driverAdapterError?: {
    cause?: {
      constraint?: { index?: string };
    };
  };
};

const DOCUMENTED_INDEXES: IndexRow[] = [
  {
    indexname: 'dealer_offers_company_product_active_unique',
    tablename: 'dealer_offers',
    indexdef:
      'CREATE UNIQUE INDEX dealer_offers_company_product_active_unique ON public.dealer_offers USING btree (company_id, product_id) WHERE (status = \'active\'::"OfferStatus")',
  },
  {
    indexname: 'telegram_chats_guest_activity_idx',
    tablename: 'telegram_chats',
    indexdef:
      'CREATE INDEX telegram_chats_guest_activity_idx ON public.telegram_chats USING btree (last_interaction_at) WHERE ((user_id IS NULL) AND (unlinked_at IS NULL))',
  },
  {
    indexname: 'telegram_chats_unlinked_at_idx',
    tablename: 'telegram_chats',
    indexdef:
      'CREATE INDEX telegram_chats_unlinked_at_idx ON public.telegram_chats USING btree (unlinked_at) WHERE (unlinked_at IS NOT NULL)',
  },
  {
    indexname: 'telegram_chats_user_id_linked_unique',
    tablename: 'telegram_chats',
    indexdef:
      'CREATE UNIQUE INDEX telegram_chats_user_id_linked_unique ON public.telegram_chats USING btree (user_id) WHERE (user_id IS NOT NULL)',
  },
  {
    indexname: 'telegram_webhook_updates_processing_lease_idx',
    tablename: 'telegram_webhook_updates',
    indexdef:
      'CREATE INDEX telegram_webhook_updates_processing_lease_idx ON public.telegram_webhook_updates USING btree (lease_expires_at, received_at, id) WHERE ((status)::text = \'processing\'::text)',
  },
  {
    indexname: 'telegram_webhook_updates_received_claim_idx',
    tablename: 'telegram_webhook_updates',
    indexdef:
      'CREATE INDEX telegram_webhook_updates_received_claim_idx ON public.telegram_webhook_updates USING btree (COALESCE(next_attempt_at, received_at), id) WHERE ((status)::text = \'received\'::text)',
  },
  {
    indexname: 'telegram_webhook_updates_terminal_cleanup_idx',
    tablename: 'telegram_webhook_updates',
    indexdef:
      "CREATE INDEX telegram_webhook_updates_terminal_cleanup_idx ON public.telegram_webhook_updates USING btree (terminal_at, id) WHERE ((status)::text = ANY ((ARRAY['processed'::character varying, 'ignored'::character varying, 'failed'::character varying])::text[]))",
  },
  {
    indexname: 'user_permissions_company_unique',
    tablename: 'user_permissions',
    indexdef:
      'CREATE UNIQUE INDEX user_permissions_company_unique ON public.user_permissions USING btree (user_id, permission_id, company_id) WHERE ((company_id IS NOT NULL) AND (revoked_at IS NULL))',
  },
  {
    indexname: 'user_permissions_global_unique',
    tablename: 'user_permissions',
    indexdef:
      'CREATE UNIQUE INDEX user_permissions_global_unique ON public.user_permissions USING btree (user_id, permission_id) WHERE ((company_id IS NULL) AND (revoked_at IS NULL))',
  },
  {
    indexname: 'user_roles_active_unique',
    tablename: 'user_roles',
    indexdef:
      'CREATE UNIQUE INDEX user_roles_active_unique ON public.user_roles USING btree (user_id, role_id) WHERE (revoked_at IS NULL)',
  },
  {
    indexname: 'users_phone_active_unique',
    tablename: 'users',
    indexdef:
      'CREATE UNIQUE INDEX users_phone_active_unique ON public.users USING btree (phone) WHERE (deleted_at IS NULL)',
  },
];

async function expectUniqueIndexViolation(
  operation: Promise<unknown>,
  expectedIndex: string,
): Promise<void> {
  let caught: unknown;
  try {
    await operation;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
  const error = caught as Prisma.PrismaClientKnownRequestError;
  expect(error.code).toBe('P2002');
  const meta = error.meta as DriverAdapterMeta | undefined;
  expect(meta?.driverAdapterError?.cause?.constraint?.index).toBe(expectedIndex);
}

const FIXTURE_TIME = new Date('2026-12-24T00:00:00.000Z');

type SeedUserOverrides = Partial<Pick<Prisma.UserUncheckedCreateInput, 'status' | 'deletedAt'>>;

describe('partial unique index verification PostgreSQL integration', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = makeClient();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "user_permissions", "user_roles", "dealer_offers", "products", "companies", "permissions", "roles", "users" CASCADE',
    );
  });

  async function seedUser(id: string, phone: string, overrides: SeedUserOverrides = {}) {
    return prisma.user.create({
      data: {
        id,
        phone,
        fullName: `User ${id.slice(0, 4)}`,
        status: overrides.status ?? UserStatus.active,
        ...(overrides.deletedAt === undefined ? {} : { deletedAt: overrides.deletedAt }),
      },
    });
  }

  it('lists the documented partial unique indexes with exact names, columns and predicates', async () => {
    const rows = await prisma.$queryRawUnsafe<IndexRow[]>(
      "SELECT indexname, tablename, indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexdef LIKE '%WHERE%' ORDER BY indexname",
    );

    expect(
      rows.map((row) => ({
        indexname: row.indexname,
        tablename: row.tablename,
        indexdef: row.indexdef.replace(/\s+/g, ' ').trim(),
      })),
    ).toEqual(DOCUMENTED_INDEXES);
  });

  it('enforces active-only phone uniqueness with users_phone_active_unique', async () => {
    const activeId = '11111111-1111-4111-8111-111111111111';
    const deletedId = '22222222-2222-4222-8222-222222222222';
    const duplicateId = '33333333-3333-4333-8333-333333333333';
    const phone = '+998901111111';
    await seedUser(activeId, phone);

    await expectUniqueIndexViolation(
      seedUser(duplicateId, phone),
      'users_phone_active_unique',
    );

    await expect(
      seedUser(deletedId, phone, { status: 'deleted', deletedAt: FIXTURE_TIME }),
    ).resolves.toMatchObject({ id: deletedId });
  });

  it('enforces active role assignment uniqueness with user_roles_active_unique', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    const roleId = '22222222-2222-4222-8222-222222222222';
    await seedUser(userId, '+998902222222');
    await prisma.role.create({
      data: { id: roleId, code: 'platform_admin', name: 'Platform Admin', scope: 'platform' },
    });
    const base = {
      userId,
      roleId,
      grantedBy: null,
      revokedAt: null,
      revokedBy: null,
    };
    await prisma.userRole.create({
      data: { id: '33333333-3333-4333-8333-333333333333', ...base },
    });

    await expectUniqueIndexViolation(
      prisma.userRole.create({
        data: { id: '44444444-4444-4444-8444-444444444444', ...base },
      }),
      'user_roles_active_unique',
    );

    await expect(
      prisma.userRole.create({
        data: {
          id: '55555555-5555-4555-8555-555555555555',
          ...base,
          revokedAt: FIXTURE_TIME,
          revokedBy: '11111111-1111-4111-8111-111111111111',
        },
      }),
    ).resolves.toMatchObject({ id: '55555555-5555-4555-8555-555555555555' });
  });

  it('enforces global and company-scoped active grant uniqueness with exact index names', async () => {
    const actorId = '11111111-1111-4111-8111-111111111111';
    const granteeId = '22222222-2222-4222-8222-222222222222';
    const grantorId = '33333333-3333-4333-8333-333333333333';
    const permissionId = '44444444-4444-4444-8444-444444444444';
    const companyId = '55555555-5555-4555-8555-555555555555';
    await seedUser(actorId, '+998903333331');
    await seedUser(granteeId, '+998903333332');
    await seedUser(grantorId, '+998903333333');
    await prisma.permission.create({
      data: { id: permissionId, code: 'catalog:read', description: 'Read catalog' },
    });
    await prisma.company.create({
      data: {
        id: companyId,
        type: 'dealer',
        name: 'Dealer Co',
        status: 'verified',
        primaryUserId: actorId,
        stir: '902000001',
      },
    });
    const expiresAt = new Date('2099-01-01T00:00:00.000Z');
    const base = {
      userId: granteeId,
      permissionId,
      grantedBy: grantorId,
      reason: 'verified test grant',
      expiresAt,
      revokedAt: null,
      revokedBy: null,
    };
    await prisma.userPermission.create({
      data: { id: '66666666-6666-4666-8666-666666666666', companyId: null, ...base },
    });

    await expectUniqueIndexViolation(
      prisma.userPermission.create({
        data: { id: '77777777-7777-4777-8777-777777777777', companyId: null, ...base },
      }),
      'user_permissions_global_unique',
    );

    await prisma.userPermission.create({
      data: { id: '88888888-8888-4888-8888-888888888888', companyId, ...base },
    });

    await expectUniqueIndexViolation(
      prisma.userPermission.create({
        data: { id: '99999999-9999-4999-8999-999999999999', companyId, ...base },
      }),
      'user_permissions_company_unique',
    );

    await expect(
      prisma.userPermission.create({
        data: {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          companyId: null,
          ...base,
          revokedAt: FIXTURE_TIME,
          revokedBy: grantorId,
        },
      }),
    ).resolves.toMatchObject({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
  });

  it('enforces one active offer per company and product with dealer_offers_company_product_active_unique', async () => {
    const ownerId = '11111111-1111-4111-8111-111111111111';
    const companyId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await seedUser(ownerId, '+998904444444');
    await prisma.company.create({
      data: {
        id: companyId,
        type: 'dealer',
        name: 'Dealer Co',
        status: 'verified',
        primaryUserId: ownerId,
        stir: '902000002',
      },
    });
    await prisma.product.create({
      data: {
        id: productId,
        nameUz: 'Test product',
        dimension: 'count',
        baseUnit: 'piece',
        baseQuantity: 1,
        status: 'active',
      },
    });
    const base = {
      companyId,
      productId,
      price: '100.00',
      currency: 'UZS',
      sellingUnit: 'piece' as const,
      minOrderQty: 1,
      availabilityStatus: 'in_stock' as const,
      lastConfirmedAt: FIXTURE_TIME,
    };
    await prisma.dealerOffer.create({
      data: { id: '44444444-4444-4444-8444-444444444444', status: 'active', ...base },
    });

    await expectUniqueIndexViolation(
      prisma.dealerOffer.create({
        data: { id: '55555555-5555-4555-8555-555555555555', status: 'active', ...base },
      }),
      'dealer_offers_company_product_active_unique',
    );

    await expect(
      prisma.dealerOffer.create({
        data: { id: '66666666-6666-4666-8666-666666666666', status: 'archived', ...base },
      }),
    ).resolves.toMatchObject({ id: '66666666-6666-4666-8666-666666666666' });
  });
});
