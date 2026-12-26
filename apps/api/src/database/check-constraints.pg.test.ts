import { describe, beforeAll, afterAll, beforeEach, it, expect } from 'vitest';
import { Pool } from 'pg';

const DATABASE_URL = process.env.DATABASE_URL ?? '';
if (DATABASE_URL.length === 0) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

type CheckConstraintRow = {
  conname: string;
  tablename: string;
  convalidated: boolean;
  definition: string;
};

type DatabaseErrorLike = { code?: string; constraint?: string };

const CHECK_CONSTRAINTS: Array<{ name: string; table: string; fragment: string }> = [
  {
    name: 'users_deleted_at_status_check',
    table: 'users',
    fragment: "(status = 'deleted'::\"UserStatus\") = (deleted_at IS NOT NULL)",
  },
  {
    name: 'user_roles_revoke_pair_check',
    table: 'user_roles',
    fragment: '(revoked_at IS NULL) = (revoked_by IS NULL)',
  },
  {
    name: 'user_permissions_revoke_pair_check',
    table: 'user_permissions',
    fragment: '(revoked_at IS NULL) = (revoked_by IS NULL)',
  },
  {
    name: 'user_permissions_no_self_grant',
    table: 'user_permissions',
    fragment: '(user_id <> granted_by)',
  },
  {
    name: 'companies_dealer_stir_required',
    table: 'companies',
    fragment: 'btrim',
  },
  {
    name: 'audit_logs_actor_type_check',
    table: 'audit_logs',
    fragment: "(actor_type = 'user'::\"AuditActorType\")",
  },
];

const FIXTURE_TIME = '2026-12-21T10:00:00.000Z';
const EXPIRES_PAST = '2020-01-01T00:00:00.000Z';
const EXPIRES_FUTURE = '2099-01-01T00:00:00.000Z';

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

describe('DB-002 CHECK constraint verification PostgreSQL integration', () => {
  let pool: Pool;

  beforeAll(() => {
    pool = new Pool({ connectionString: DATABASE_URL, max: 4 });
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    await pool.query(
      'TRUNCATE TABLE "audit_logs", "user_permissions", "user_roles", "dealer_offers", "products", "contact_events", "companies", "permissions", "roles", "users" CASCADE',
    );
  });

  async function seedUser(
    id: string,
    phone: string,
    status = 'active',
    deletedAt: string | null = null,
  ): Promise<void> {
    await pool.query(
      'INSERT INTO "users" ("id", "phone", "full_name", "status", "deleted_at", "updated_at") VALUES ($1, $2, $3, $4::"UserStatus", $5::timestamptz, $6::timestamptz)',
      [id, phone, `User ${id.slice(-4)}`, status, deletedAt, FIXTURE_TIME],
    );
  }

  async function seedRole(id: string, code: string): Promise<void> {
    await pool.query(
      'INSERT INTO "roles" ("id", "code", "name", "scope") VALUES ($1, $2, $3, \'platform\'::"RoleScope")',
      [id, code, `Role ${code}`],
    );
  }

  async function seedPermission(id: string, code: string): Promise<void> {
    await pool.query(
      'INSERT INTO "permissions" ("id", "code") VALUES ($1, $2)',
      [id, code],
    );
  }

  async function seedCompany(
    id: string,
    ownerId: string,
    type = 'dealer',
    stir: string | null = '123456789',
  ): Promise<void> {
    await pool.query(
      'INSERT INTO "companies" ("id", "type", "name", "stir", "status", "primary_user_id", "updated_at") VALUES ($1, $2::"CompanyType", $3, $4, \'verified\'::"CompanyStatus", $5, $6::timestamptz)',
      [id, type, `Company ${id.slice(-4)}`, stir, ownerId, FIXTURE_TIME],
    );
  }

  async function expectCheckViolation(
    sql: string,
    params: unknown[],
    expectedConstraint: string,
  ): Promise<void> {
    let caught: unknown;
    try {
      await pool.query(sql, params);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeDefined();
    const error = caught as DatabaseErrorLike;
    expect(error.code).toBe('23514');
    expect(error.constraint).toBe(expectedConstraint);
  }

  async function expectValid(sql: string, params: unknown[]): Promise<void> {
    await expect(pool.query(sql, params)).resolves.toBeDefined();
  }

  it('loads all documented CHECK constraints with validated status and exact table', async () => {
    const result = await pool.query<CheckConstraintRow>(
      `SELECT con.conname, rel.relname AS tablename, con.convalidated,
              pg_get_constraintdef(con.oid) AS definition
         FROM pg_constraint con
         JOIN pg_class rel ON rel.oid = con.conrelid
         JOIN pg_namespace ns ON ns.oid = rel.relnamespace
        WHERE con.contype = 'c' AND ns.nspname = 'public'
        ORDER BY con.conname`,
    );
    const byName = new Map(result.rows.map((row) => [row.conname, row]));
    for (const expected of CHECK_CONSTRAINTS) {
      const row = byName.get(expected.name);
      expect(row, expected.name).toBeDefined();
      expect(row?.tablename).toBe(expected.table);
      expect(row?.convalidated).toBe(true);
      expect(row?.definition).toContain(expected.fragment);
    }
  });

  describe('users_deleted_at_status_check', () => {
    const constraint = 'users_deleted_at_status_check';

    it('accepts active and blocked users with null deleted_at and deleted users with deleted_at', async () => {
      await seedUser(uuid(1), '+998900000001', 'active', null);
      await seedUser(uuid(2), '+998900000002', 'blocked', null);
      await seedUser(uuid(3), '+998900000003', 'deleted', FIXTURE_TIME);
      const count = await pool.query<{ count: string }>('SELECT count(*) FROM "users"');
      expect(count.rows[0]?.count).toBe('3');
    });

    it('rejects active or blocked users with deleted_at', async () => {
      for (const status of ['active', 'blocked']) {
        await expectCheckViolation(
          'INSERT INTO "users" ("id", "phone", "full_name", "status", "deleted_at", "updated_at") VALUES ($1, $2, $3, $4::"UserStatus", $5::timestamptz, $6::timestamptz)',
          [uuid(status === 'active' ? 4 : 5), `+99890000000${status === 'active' ? '4' : '5'}`, 'Bad User', status, FIXTURE_TIME, FIXTURE_TIME],
          constraint,
        );
      }
    });

    it('rejects a deleted user without deleted_at and an UPDATE that clears only deleted_at', async () => {
      await expectCheckViolation(
        'INSERT INTO "users" ("id", "phone", "full_name", "status", "deleted_at", "updated_at") VALUES ($1, $2, $3, \'deleted\'::"UserStatus", NULL, $4::timestamptz)',
        [uuid(6), '+998900000006', 'Bad Deleted User', FIXTURE_TIME],
        constraint,
      );
      await seedUser(uuid(7), '+998900000007', 'deleted', FIXTURE_TIME);
      await expectCheckViolation(
        'UPDATE "users" SET "deleted_at" = NULL WHERE "id" = $1',
        [uuid(7)],
        constraint,
      );
    });
  });

  describe('user_roles_revoke_pair_check', () => {
    const constraint = 'user_roles_revoke_pair_check';

    it('accepts both revocation columns null or both populated', async () => {
      await seedUser(uuid(10), '+998900000010');
      await seedRole(uuid(11), 'platform_admin');
      await expectValid(
        'INSERT INTO "user_roles" ("id", "user_id", "role_id", "revoked_at", "revoked_by") VALUES ($1, $2, $3, NULL, NULL)',
        [uuid(12), uuid(10), uuid(11)],
      );
      await expectValid(
        'INSERT INTO "user_roles" ("id", "user_id", "role_id", "revoked_at", "revoked_by") VALUES ($1, $2, $3, $4::timestamptz, $5)',
        [uuid(13), uuid(10), uuid(11), FIXTURE_TIME, uuid(10)],
      );
    });

    it('rejects either incomplete revocation pair on INSERT and UPDATE', async () => {
      await seedUser(uuid(20), '+998900000020');
      await seedRole(uuid(21), 'platform_admin');
      await expectCheckViolation(
        'INSERT INTO "user_roles" ("id", "user_id", "role_id", "revoked_at", "revoked_by") VALUES ($1, $2, $3, $4::timestamptz, NULL)',
        [uuid(22), uuid(20), uuid(21), FIXTURE_TIME],
        constraint,
      );
      await expectCheckViolation(
        'INSERT INTO "user_roles" ("id", "user_id", "role_id", "revoked_at", "revoked_by") VALUES ($1, $2, $3, NULL, $4)',
        [uuid(23), uuid(20), uuid(21), uuid(20)],
        constraint,
      );
      await pool.query(
        'INSERT INTO "user_roles" ("id", "user_id", "role_id", "revoked_at", "revoked_by") VALUES ($1, $2, $3, NULL, NULL)',
        [uuid(24), uuid(20), uuid(21)],
      );
      await expectCheckViolation(
        'UPDATE "user_roles" SET "revoked_at" = $2::timestamptz WHERE "id" = $1',
        [uuid(24), FIXTURE_TIME],
        constraint,
      );
    });
  });

  describe('user_permissions_revoke_pair_check', () => {
    const constraint = 'user_permissions_revoke_pair_check';

    it('accepts both revocation columns null, both populated, and an expired unrevoked grant', async () => {
      await seedUser(uuid(30), '+998900000030');
      await seedUser(uuid(31), '+998900000031');
      await seedPermission(uuid(32), 'catalog:read');
      await expectValid(
        'INSERT INTO "user_permissions" ("id", "user_id", "permission_id", "granted_by", "reason", "expires_at", "revoked_at", "revoked_by") VALUES ($1, $2, $3, $4, $5, $6::timestamptz, NULL, NULL)',
        [uuid(33), uuid(30), uuid(32), uuid(31), 'grant', EXPIRES_FUTURE],
      );
      await expectValid(
        'INSERT INTO "user_permissions" ("id", "user_id", "permission_id", "granted_by", "reason", "expires_at", "revoked_at", "revoked_by") VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz, $8)',
        [uuid(34), uuid(30), uuid(32), uuid(31), 'grant', EXPIRES_PAST, FIXTURE_TIME, uuid(31)],
      );
    });

    it('rejects either incomplete revocation pair on INSERT and UPDATE', async () => {
      await seedUser(uuid(40), '+998900000040');
      await seedUser(uuid(41), '+998900000041');
      await seedPermission(uuid(42), 'catalog:read');
      await expectCheckViolation(
        'INSERT INTO "user_permissions" ("id", "user_id", "permission_id", "granted_by", "reason", "expires_at", "revoked_at", "revoked_by") VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz, NULL)',
        [uuid(43), uuid(40), uuid(42), uuid(41), 'grant', EXPIRES_FUTURE, FIXTURE_TIME],
        constraint,
      );
      await expectCheckViolation(
        'INSERT INTO "user_permissions" ("id", "user_id", "permission_id", "granted_by", "reason", "expires_at", "revoked_at", "revoked_by") VALUES ($1, $2, $3, $4, $5, $6::timestamptz, NULL, $7)',
        [uuid(44), uuid(40), uuid(42), uuid(41), 'grant', EXPIRES_FUTURE, uuid(41)],
        constraint,
      );
      await pool.query(
        'INSERT INTO "user_permissions" ("id", "user_id", "permission_id", "granted_by", "reason", "expires_at", "revoked_at", "revoked_by") VALUES ($1, $2, $3, $4, $5, $6::timestamptz, NULL, NULL)',
        [uuid(45), uuid(40), uuid(42), uuid(41), 'grant', EXPIRES_FUTURE],
      );
      await expectCheckViolation(
        'UPDATE "user_permissions" SET "revoked_by" = $2 WHERE "id" = $1',
        [uuid(45), uuid(41)],
        constraint,
      );
    });
  });

  describe('user_permissions_no_self_grant', () => {
    const constraint = 'user_permissions_no_self_grant';

    it('accepts different user_id and granted_by and rejects identical values', async () => {
      await seedUser(uuid(50), '+998900000050');
      await seedUser(uuid(51), '+998900000051');
      await seedPermission(uuid(52), 'catalog:read');
      await expectValid(
        'INSERT INTO "user_permissions" ("id", "user_id", "permission_id", "granted_by", "reason", "expires_at") VALUES ($1, $2, $3, $4, $5, $6::timestamptz)',
        [uuid(53), uuid(50), uuid(52), uuid(51), 'grant', EXPIRES_FUTURE],
      );
      await expectCheckViolation(
        'INSERT INTO "user_permissions" ("id", "user_id", "permission_id", "granted_by", "reason", "expires_at") VALUES ($1, $2, $3, $4, $5, $6::timestamptz)',
        [uuid(54), uuid(50), uuid(52), uuid(50), 'self grant', EXPIRES_FUTURE],
        constraint,
      );
      await seedPermission(uuid(56), 'catalog:write');
      await pool.query(
        'INSERT INTO "user_permissions" ("id", "user_id", "permission_id", "granted_by", "reason", "expires_at") VALUES ($1, $2, $3, $4, $5, $6::timestamptz)',
        [uuid(55), uuid(50), uuid(56), uuid(51), 'grant', EXPIRES_FUTURE],
      );
      await expectCheckViolation(
        'UPDATE "user_permissions" SET "granted_by" = $2 WHERE "id" = $1',
        [uuid(55), uuid(50)],
        constraint,
      );
    });
  });

  describe('companies_dealer_stir_required', () => {
    const constraint = 'companies_dealer_stir_required';

    it('accepts a valid dealer STIR and non-dealer companies without STIR', async () => {
      await seedUser(uuid(60), '+998900000060');
      await seedCompany(uuid(61), uuid(60), 'dealer', '123456789');
      await seedCompany(uuid(62), uuid(60), 'store', null);
      await seedCompany(uuid(63), uuid(60), 'distributor', null);
      await seedCompany(uuid(64), uuid(60), 'store', '   ');
      const count = await pool.query<{ count: string }>('SELECT count(*) FROM "companies"');
      expect(count.rows[0]?.count).toBe('4');
    });

    it('rejects dealer STIR that is NULL, empty or whitespace-only for all trim whitespace', async () => {
      await seedUser(uuid(70), '+998900000070');
      const invalidStirValues: Array<string | null> = [
        null,
        '',
        '   ',
        '\t',
        '\r',
        '\n',
        ' \t\r\n',
        '\u00A0',
        '\u1680',
        '\u2000',
        '\u200A',
        '\u2028',
        '\u2029',
        '\u202F',
        '\u205F',
        '\u3000',
        '\uFEFF',
        ' \u3000\t\uFEFF ',
      ];
      for (const [index, stir] of invalidStirValues.entries()) {
        await expectCheckViolation(
          'INSERT INTO "companies" ("id", "type", "name", "stir", "status", "primary_user_id", "updated_at") VALUES ($1, \'dealer\'::"CompanyType", $2, $3, \'pending\'::"CompanyStatus", $4, $5::timestamptz)',
          [uuid(700 + index), `Bad Dealer ${index}`, stir, uuid(70), FIXTURE_TIME],
          constraint,
        );
      }
    });

    it('rejects an UPDATE that clears dealer STIR and accepts a valid non-empty value after whitespace trim', async () => {
      await seedUser(uuid(80), '+998900000080');
      await seedCompany(uuid(81), uuid(80), 'dealer', '123456789');
      await expectCheckViolation(
        'UPDATE "companies" SET "stir" = NULL WHERE "id" = $1',
        [uuid(81)],
        constraint,
      );
      await expectValid(
        'UPDATE "companies" SET "stir" = $2 WHERE "id" = $1',
        [uuid(81), ' 123456789 '],
      );
    });
  });

  describe('audit_logs_actor_type_check', () => {
    const constraint = 'audit_logs_actor_type_check';

    it('accepts user actor with user id and system actor without user id', async () => {
      await seedUser(uuid(90), '+998900000090');
      await expectValid(
        'INSERT INTO "audit_logs" ("id", "actor_user_id", "actor_type", "action", "entity_type") VALUES ($1, $2, \'user\'::"AuditActorType", $3, $4)',
        [uuid(91), uuid(90), 'test.user', 'Test'],
      );
      await expectValid(
        'INSERT INTO "audit_logs" ("id", "actor_user_id", "actor_type", "action", "entity_type") VALUES ($1, NULL, \'system\'::"AuditActorType", $2, $3)',
        [uuid(92), 'test.system', 'Test'],
      );
    });

    it('rejects user actor without user id and system actor with user id on INSERT and UPDATE', async () => {
      await seedUser(uuid(100), '+998900000100');
      await expectCheckViolation(
        'INSERT INTO "audit_logs" ("id", "actor_user_id", "actor_type", "action", "entity_type") VALUES ($1, NULL, \'user\'::"AuditActorType", $2, $3)',
        [uuid(101), 'test.user', 'Test'],
        constraint,
      );
      await expectCheckViolation(
        'INSERT INTO "audit_logs" ("id", "actor_user_id", "actor_type", "action", "entity_type") VALUES ($1, $2, \'system\'::"AuditActorType", $3, $4)',
        [uuid(102), uuid(100), 'test.system', 'Test'],
        constraint,
      );
      await pool.query(
        'INSERT INTO "audit_logs" ("id", "actor_user_id", "actor_type", "action", "entity_type") VALUES ($1, $2, \'user\'::"AuditActorType", $3, $4)',
        [uuid(103), uuid(100), 'test.user', 'Test'],
      );
      await expectCheckViolation(
        'UPDATE "audit_logs" SET "actor_user_id" = NULL WHERE "id" = $1',
        [uuid(103)],
        constraint,
      );
      await pool.query(
        'INSERT INTO "audit_logs" ("id", "actor_user_id", "actor_type", "action", "entity_type") VALUES ($1, NULL, \'system\'::"AuditActorType", $2, $3)',
        [uuid(104), 'test.system', 'Test'],
      );
      await expectCheckViolation(
        'UPDATE "audit_logs" SET "actor_user_id" = $2 WHERE "id" = $1',
        [uuid(104), uuid(100)],
        constraint,
      );
    });
  });
});
