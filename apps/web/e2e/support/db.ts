import { execFileSync } from 'node:child_process';
import { randomInt, randomUUID } from 'node:crypto';

const CONTAINER = process.env.E2E_DB_CONTAINER ?? 'xdealer-pg-otp';
const DB_USER = process.env.E2E_DB_USER ?? 'xdealer';
const DB_NAME = 'xdealer_e2e';
const DISPOSABLE_MARKER = 'xdealer-e2e-disposable';
const REGION_ID = '99999999-9999-4999-8999-999999999999';
const API_BASE = process.env.E2E_API_BASE_URL ?? 'http://127.0.0.1:4001/api/v1';
const TEST_TOKEN = process.env.E2E_TEST_TOKEN ?? 'e2e-local-token';

const ROLES = [
  ['eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'store_user', 'Store User'],
  ['ffffffff-ffff-4fff-8fff-ffffffffffff', 'dealer_owner', 'Dealer Owner'],
] as const;

const PERMISSIONS = [
  ['11111111-2222-4222-8222-222222222221', 'search:read'],
  ['11111111-2222-4222-8222-222222222222', 'contact:create'],
  ['11111111-2222-4222-8222-222222222223', 'offer:read'],
  ['11111111-2222-4222-8222-222222222224', 'offer:create'],
  ['11111111-2222-4222-8222-222222222225', 'offer:update'],
  ['11111111-2222-4222-8222-222222222226', 'offer:archive'],
] as const;

const ROLE_PERMISSIONS: Readonly<Record<string, readonly string[]>> = {
  store_user: ['search:read', 'contact:create'],
  dealer_owner: ['offer:read', 'offer:create', 'offer:update', 'offer:archive'],
};

const SEED_USERS = [
  ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '+998900000001', 'Store User'],
  ['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '+998900000002', 'Dealer User'],
] as const;

function assertE2eDatabaseAccessEnabled(): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('E2E fixtures are not allowed in production.');
  }
  const optedIn =
    process.env.E2E_MODE === 'integration' || process.env.E2E_ALLOW_DESTRUCTIVE === '1';
  if (!optedIn) {
    throw new Error('E2E database fixtures require E2E_MODE=integration or E2E_ALLOW_DESTRUCTIVE=1.');
  }
}

/** Execute SQL against the disposable E2E database through its local container. */
export function sql(query: string): string {
  assertE2eDatabaseAccessEnabled();
  return String(
    execFileSync(
      'docker',
      [
        'exec',
        '-i',
        CONTAINER,
        'psql',
        '-U',
        DB_USER,
        '-d',
        DB_NAME,
        '-v',
        'ON_ERROR_STOP=1',
        '-tA',
        '-F',
        '|',
      ],
      { input: query, encoding: 'utf8' },
    ),
  ).trim();
}

export function assertDisposableE2eDatabase(): void {
  assertE2eDatabaseAccessEnabled();
  const identity = sql(
    `SELECT current_database() || '|' ||
            coalesce(shobj_description(oid, 'pg_database'), '')
       FROM pg_database
      WHERE datname = current_database()`,
  );
  if (identity !== `${DB_NAME}|${DISPOSABLE_MARKER}`) {
    throw new Error('Connected database is not the disposable E2E database.');
  }
}

let baselineReady = false;

/**
 * Idempotently restore only the known E2E baseline rows (roles, permissions
 * and the two seed users checked by the API database guard). Never truncates.
 */
export function ensureBaseline(): void {
  if (baselineReady) {
    return;
  }
  assertDisposableE2eDatabase();
  const statements: string[] = ['BEGIN;'];
  for (const [id, code, name] of ROLES) {
    statements.push(
      `INSERT INTO roles (id, code, name, scope) VALUES ('${id}', '${code}', '${name}', 'company') ON CONFLICT (code) DO NOTHING;`,
    );
  }
  for (const [id, code] of PERMISSIONS) {
    statements.push(
      `INSERT INTO permissions (id, code) VALUES ('${id}', '${code}') ON CONFLICT (code) DO NOTHING;`,
    );
  }
  for (const [roleCode, permissionCodes] of Object.entries(ROLE_PERMISSIONS)) {
    for (const permissionCode of permissionCodes) {
      statements.push(
        `INSERT INTO role_permissions (role_id, permission_id)
         SELECT r.id, p.id FROM roles r, permissions p
          WHERE r.code = '${roleCode}' AND p.code = '${permissionCode}'
         ON CONFLICT DO NOTHING;`,
      );
    }
  }
  for (const [id, phone, fullName] of SEED_USERS) {
    statements.push(
      `INSERT INTO users (id, phone, full_name, preferred_language, status, created_at, updated_at)
       VALUES ('${id}', '${phone}', '${fullName}', 'uz-Latn', 'active', now(), now())
       ON CONFLICT (id) DO NOTHING;`,
    );
  }
  statements.push('COMMIT;');
  sql(statements.join('\n'));
  baselineReady = true;
}

function quote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function uniquePhone(): string {
  return `+99890${randomInt(1_000_000, 10_000_000)}`;
}

function uniqueStir(): string {
  return `77${randomInt(1_000_000, 10_000_000)}`;
}

function uuidList(values: Iterable<string>): string {
  return [...values].map((value) => quote(value)).join(', ');
}

export interface FixtureUser {
  readonly id: string;
  readonly phone: string;
  readonly fullName: string;
}

export interface CreateDealerCompanyOptions {
  readonly ownerUserId: string;
  readonly name: string;
  readonly memberUserId?: string | undefined;
  readonly memberRoleId?: string | undefined;
  readonly membershipStatus?: 'active' | 'removed' | undefined;
  readonly withOffer?: boolean | undefined;
}

export interface CreatedDealerCompany {
  readonly companyId: string;
  readonly productId: string | null;
  readonly offerId: string | null;
}

export interface BaseFixture {
  readonly suffix: string;
  readonly marker: string;
  readonly storeUser: FixtureUser;
  readonly dealerUser: FixtureUser;
  readonly storeCompanyId: string;
  readonly storeCompanyName: string;
  readonly dealerCompanyId: string;
  readonly dealerCompanyName: string;
  readonly dealerPhone: string;
  readonly cocaId: string;
  readonly cocaName: string;
  readonly pepsiId: string;
  readonly pepsiName: string;
  readonly offerId: string;
  createUser(namePrefix: string): FixtureUser;
  createNoPermissionRole(): string;
  createDealerCompany(options: CreateDealerCompanyOptions): CreatedDealerCompany;
  setMembershipStatus(companyId: string, userId: string, status: 'active' | 'removed'): void;
  cleanup(): Promise<void>;
}

function insertUserSql(user: FixtureUser): string {
  return `INSERT INTO users (id, phone, full_name, preferred_language, status, created_at, updated_at)
          VALUES (${quote(user.id)}, ${quote(user.phone)}, ${quote(user.fullName)}, 'uz-Latn', 'active', now(), now());`;
}

/**
 * Create an isolated per-test fixture: unique users, companies, memberships,
 * products and an active dealer offer. Cleanup removes only the rows created
 * by this fixture. The base baseline rows are ensured idempotently.
 */
export function createBaseFixture(): BaseFixture {
  ensureBaseline();
  const suffix = randomUUID().replace(/-/g, '').slice(0, 6);
  const marker = `xdealer-e2e-fixture:${randomUUID()}`;
  const userIds = new Set<string>();
  const phones = new Set<string>();
  const companyIds = new Set<string>();
  const productIds = new Set<string>();
  const offerIds = new Set<string>();
  const roleIds = new Set<string>();

  const makeUser = (namePrefix: string): FixtureUser => {
    const user: FixtureUser = {
      id: randomUUID(),
      phone: uniquePhone(),
      fullName: `${namePrefix} ${suffix}`,
    };
    userIds.add(user.id);
    phones.add(user.phone);
    return user;
  };

  const storeUser = makeUser('Store User');
  const dealerUser = makeUser('Dealer User');
  const dealerPhone = dealerUser.phone;
  const storeCompanyId = randomUUID();
  const storeCompanyName = `Store Co ${suffix}`;
  const dealerCompanyId = randomUUID();
  const dealerCompanyName = `Dealer Co ${suffix}`;
  const storeId = randomUUID();
  const dealerId = randomUUID();
  const storeMemberId = randomUUID();
  const dealerMemberId = randomUUID();
  const cocaId = randomUUID();
  const pepsiId = randomUUID();
  const cocaName = `Coca-Cola 1.5 L ${suffix}`;
  const pepsiName = `Pepsi 1 L ${suffix}`;
  const offerId = randomUUID();
  const dealerStir = uniqueStir();

  companyIds.add(storeCompanyId);
  companyIds.add(dealerCompanyId);
  productIds.add(cocaId);
  productIds.add(pepsiId);
  offerIds.add(offerId);

  const setupSql = `BEGIN;
${insertUserSql(storeUser)}
${insertUserSql(dealerUser)}
INSERT INTO companies (id, type, name, stir, region_id, status, primary_user_id, description, created_at, updated_at)
VALUES (${quote(storeCompanyId)}, 'store', ${quote(storeCompanyName)}, NULL, ${quote(REGION_ID)}, 'verified', ${quote(storeUser.id)}, ${quote(marker)}, now(), now());
INSERT INTO companies (id, type, name, stir, region_id, status, primary_user_id, description, created_at, updated_at)
VALUES (${quote(dealerCompanyId)}, 'dealer', ${quote(dealerCompanyName)}, ${quote(dealerStir)}, ${quote(REGION_ID)}, 'verified', ${quote(dealerUser.id)}, ${quote(marker)}, now(), now());
INSERT INTO stores (id, company_id, created_at, updated_at)
VALUES (${quote(storeId)}, ${quote(storeCompanyId)}, now(), now());
INSERT INTO dealers (id, company_id, responsible_person, telegram_username, phone, created_at, updated_at)
VALUES (${quote(dealerId)}, ${quote(dealerCompanyId)}, ${quote(`Dealer ${suffix}`)}, ${quote(`dealer_${suffix}`)}, ${quote(dealerPhone)}, now(), now());
INSERT INTO company_members (id, company_id, user_id, role_id, status, created_at)
VALUES (${quote(storeMemberId)}, ${quote(storeCompanyId)}, ${quote(storeUser.id)}, (SELECT id FROM roles WHERE code = 'store_user'), 'active', now());
INSERT INTO company_members (id, company_id, user_id, role_id, status, created_at)
VALUES (${quote(dealerMemberId)}, ${quote(dealerCompanyId)}, ${quote(dealerUser.id)}, (SELECT id FROM roles WHERE code = 'dealer_owner'), 'active', now());
INSERT INTO products (id, name_uz, name_ru, brand, category, dimension, base_unit, base_quantity, status, created_at, updated_at)
VALUES (${quote(cocaId)}, ${quote(cocaName)}, ${quote(`Кока-Кола 1,5 л ${suffix}`)}, 'Coca-Cola', 'Ichimliklar', 'volume', 'milliliter', 1500, 'active', now(), now());
INSERT INTO products (id, name_uz, name_ru, brand, category, dimension, base_unit, base_quantity, status, created_at, updated_at)
VALUES (${quote(pepsiId)}, ${quote(pepsiName)}, ${quote(`Пепси 1 л ${suffix}`)}, 'Pepsi', 'Ichimliklar', 'volume', 'milliliter', 1000, 'active', now(), now());
INSERT INTO dealer_offers (id, company_id, product_id, price, currency, selling_unit, pack_quantity, min_order_qty, availability_status, last_confirmed_at, status, created_by, updated_by, created_at, updated_at)
VALUES (${quote(offerId)}, ${quote(dealerCompanyId)}, ${quote(cocaId)}, 12500.00, 'UZS', 'box', 6, 2, 'in_stock', now(), 'active', ${quote(dealerUser.id)}, ${quote(dealerUser.id)}, now(), now());
COMMIT;`;

  sql(setupSql);

  const fixture: BaseFixture = {
    suffix,
    marker,
    storeUser,
    dealerUser,
    storeCompanyId,
    storeCompanyName,
    dealerCompanyId,
    dealerCompanyName,
    dealerPhone,
    cocaId,
    cocaName,
    pepsiId,
    pepsiName,
    offerId,
    createUser(namePrefix: string): FixtureUser {
      const user = makeUser(namePrefix);
      sql(insertUserSql(user));
      return user;
    },
    createNoPermissionRole(): string {
      const roleId = randomUUID();
      roleIds.add(roleId);
      const code = `e2e_noperm_${suffix}_${roleIds.size}`;
      sql(
        `INSERT INTO roles (id, code, name, scope) VALUES (${quote(roleId)}, ${quote(code)}, ${quote(`E2E No Permission ${suffix}`)}, 'company');`,
      );
      return roleId;
    },
    createDealerCompany(options: CreateDealerCompanyOptions): CreatedDealerCompany {
      const companyId = randomUUID();
      const dealerRowId = randomUUID();
      companyIds.add(companyId);
      const statements: string[] = ['BEGIN;'];
      statements.push(
        `INSERT INTO companies (id, type, name, stir, region_id, status, primary_user_id, description, created_at, updated_at)
         VALUES (${quote(companyId)}, 'dealer', ${quote(options.name)}, ${quote(uniqueStir())}, ${quote(REGION_ID)}, 'verified', ${quote(options.ownerUserId)}, ${quote(marker)}, now(), now());`,
      );
      statements.push(
        `INSERT INTO dealers (id, company_id, responsible_person, telegram_username, phone, created_at, updated_at)
         VALUES (${quote(dealerRowId)}, ${quote(companyId)}, ${quote(`Dealer ${suffix}`)}, ${quote(`dealer_${suffix}`)}, ${quote(dealerPhone)}, now(), now());`,
      );
      if (options.memberUserId !== undefined) {
        const memberRowId = randomUUID();
        const roleExpr =
          options.memberRoleId !== undefined
            ? quote(options.memberRoleId)
            : `(SELECT id FROM roles WHERE code = 'dealer_owner')`;
        const status = options.membershipStatus ?? 'active';
        statements.push(
          `INSERT INTO company_members (id, company_id, user_id, role_id, status, created_at)
           VALUES (${quote(memberRowId)}, ${quote(companyId)}, ${quote(options.memberUserId)}, ${roleExpr}, ${quote(status)}, now());`,
        );
      }
      let productId: string | null = null;
      let offerId: string | null = null;
      if (options.withOffer === true) {
        productId = randomUUID();
        offerId = randomUUID();
        productIds.add(productId);
        offerIds.add(offerId);
        statements.push(
          `INSERT INTO products (id, name_uz, brand, category, dimension, base_unit, base_quantity, status, created_at, updated_at)
           VALUES (${quote(productId)}, ${quote(`Cross Product ${suffix} ${productIds.size}`)}, 'E2E', 'Test', 'volume', 'milliliter', 1000, 'active', now(), now());`,
        );
        statements.push(
          `INSERT INTO dealer_offers (id, company_id, product_id, price, currency, selling_unit, min_order_qty, availability_status, last_confirmed_at, status, created_by, updated_by, created_at, updated_at)
           VALUES (${quote(offerId)}, ${quote(companyId)}, ${quote(productId)}, 15000.00, 'UZS', 'piece', 1, 'in_stock', now(), 'active', ${quote(options.ownerUserId)}, ${quote(options.ownerUserId)}, now(), now());`,
        );
      }
      statements.push('COMMIT;');
      sql(statements.join('\n'));
      return { companyId, productId, offerId };
    },
    setMembershipStatus(companyId: string, userId: string, status: 'active' | 'removed'): void {
      sql(
        `UPDATE company_members SET status = ${quote(status)} WHERE company_id = ${quote(companyId)} AND user_id = ${quote(userId)};`,
      );
    },
    async cleanup(): Promise<void> {
      for (const phone of phones) {
        try {
          await fetch(`${API_BASE}/auth/test/otp?phone=${encodeURIComponent(phone)}`, {
            method: 'DELETE',
            headers: { 'X-E2E-Test-Token': TEST_TOKEN },
          });
        } catch {
          // Best effort: the database cleanup below still removes the OTP rows.
        }
      }
      if (companyIds.size === 0 && productIds.size === 0 && userIds.size === 0) {
        return;
      }
      const statements: string[] = ['BEGIN;'];
      if (userIds.size > 0) {
        statements.push(
          `DELETE FROM contact_events WHERE store_user_id IN (${uuidList(userIds)}) OR store_company_id IN (${uuidList(companyIds)}) OR offer_id IN (${uuidList(offerIds)});`,
          `DELETE FROM audit_logs WHERE actor_user_id IN (${uuidList(userIds)}) OR company_id IN (${uuidList(companyIds)}) OR entity_id IN (${uuidList([...userIds, ...companyIds, ...productIds, ...offerIds, ...roleIds])});`,
          `DELETE FROM refresh_tokens WHERE user_id IN (${uuidList(userIds)});`,
          `DELETE FROM user_sessions WHERE user_id IN (${uuidList(userIds)});`,
        );
      }
      if (phones.size > 0) {
        statements.push(
          `DELETE FROM otp_codes WHERE phone IN (${uuidList(phones)});`,
          `DELETE FROM verification_grants WHERE phone IN (${uuidList(phones)});`,
        );
      }
      if (companyIds.size > 0) {
        statements.push(
          `DELETE FROM dealer_offers WHERE company_id IN (${uuidList(companyIds)});`,
          `DELETE FROM company_members WHERE company_id IN (${uuidList(companyIds)}) OR user_id IN (${uuidList(userIds)});`,
          `DELETE FROM stores WHERE company_id IN (${uuidList(companyIds)});`,
          `DELETE FROM dealers WHERE company_id IN (${uuidList(companyIds)});`,
          `DELETE FROM companies WHERE id IN (${uuidList(companyIds)});`,
        );
      } else {
        statements.push(
          `DELETE FROM dealer_offers WHERE product_id IN (${uuidList(productIds)});`,
        );
      }
      if (productIds.size > 0) {
        statements.push(
          `DELETE FROM dealer_offers WHERE product_id IN (${uuidList(productIds)});`,
          `DELETE FROM products WHERE id IN (${uuidList(productIds)});`,
        );
      }
      if (roleIds.size > 0) {
        statements.push(
          `DELETE FROM role_permissions WHERE role_id IN (${uuidList(roleIds)});`,
          `DELETE FROM roles WHERE id IN (${uuidList(roleIds)});`,
        );
      }
      if (userIds.size > 0) {
        statements.push(`DELETE FROM users WHERE id IN (${uuidList(userIds)});`);
      }
      statements.push('COMMIT;');
      sql(statements.join('\n'));
    },
  };

  return fixture;
}
