import { pathToFileURL } from 'node:url';

import { loadConfig } from '../config/env.js';
import { connectVerifiedE2eDatabase, type E2eEnvironment } from './database-safety.js';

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
  [
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '+998900000001',
    'Store User',
  ],
  [
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '+998900000002',
    'Dealer User',
  ],
] as const;

/**
 * Idempotently restore only the E2E baseline catalog rows: the two seed users
 * required by the database safety guard, the company roles and the permission
 * catalog used by per-test authorization fixtures. It never truncates and
 * never touches records outside these known fixture codes/ids.
 */
export async function ensureE2eBaseline(env: E2eEnvironment = process.env): Promise<void> {
  const config = loadConfig(env);
  const pool = await connectVerifiedE2eDatabase(config, env, { requireSeededUsers: false });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    for (const [id, code, name] of ROLES) {
      await client.query(
        `INSERT INTO roles (id, code, name, scope)
         VALUES ($1::uuid, $2, $3, 'company')
         ON CONFLICT (code) DO NOTHING`,
        [id, code, name],
      );
    }

    for (const [id, code] of PERMISSIONS) {
      await client.query(
        `INSERT INTO permissions (id, code)
         VALUES ($1::uuid, $2)
         ON CONFLICT (code) DO NOTHING`,
        [id, code],
      );
    }

    for (const [roleCode, permissionCodes] of Object.entries(ROLE_PERMISSIONS)) {
      for (const permissionCode of permissionCodes) {
        await client.query(
          `INSERT INTO role_permissions (role_id, permission_id)
           SELECT r.id, p.id
             FROM roles r, permissions p
            WHERE r.code = $1 AND p.code = $2
           ON CONFLICT DO NOTHING`,
          [roleCode, permissionCode],
        );
      }
    }

    for (const [id, phone, fullName] of SEED_USERS) {
      await client.query(
        `INSERT INTO users (id, phone, full_name, preferred_language, status, created_at, updated_at)
         VALUES ($1::uuid, $2, $3, 'uz-Latn', 'active', now(), now())
         ON CONFLICT (id) DO NOTHING`,
        [id, phone, fullName],
      );
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

const isDirectRun =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  try {
    await ensureE2eBaseline(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'E2E baseline seed failed.');
    process.exit(1);
  }
}
