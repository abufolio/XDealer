import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

import { AUTHORIZATION_CATALOG } from '@xdealer/shared';

import { loadConfig } from '../config/env.js';
import { connectVerifiedE2eDatabase, type E2eEnvironment } from './database-safety.js';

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
 * Idempotently restore only the E2E baseline rows from the shared canonical
 * authorization catalog and the two seed users required by the database safety
 * guard. It never truncates and never assigns roles to users.
 */
export async function ensureE2eBaseline(env: E2eEnvironment = process.env): Promise<void> {
  const config = loadConfig(env);
  const pool = await connectVerifiedE2eDatabase(config, env, { requireSeededUsers: false });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    for (const role of AUTHORIZATION_CATALOG.roles) {
      await client.query(
        `INSERT INTO roles (id, code, name, scope)
         VALUES ($1::uuid, $2, $3, $4)
         ON CONFLICT (code) DO NOTHING`,
        [randomUUID(), role.code, role.name, role.scope],
      );
    }

    for (const permission of AUTHORIZATION_CATALOG.permissions) {
      await client.query(
        `INSERT INTO permissions (id, code, description)
         VALUES ($1::uuid, $2, $3)
         ON CONFLICT (code) DO NOTHING`,
        [randomUUID(), permission.code, permission.description],
      );
    }

    for (const role of AUTHORIZATION_CATALOG.roles) {
      for (const permissionCode of role.permissions) {
        await client.query(
          `INSERT INTO role_permissions (role_id, permission_id)
           SELECT r.id, p.id
             FROM roles r, permissions p
            WHERE r.code = $1 AND p.code = $2
           ON CONFLICT DO NOTHING`,
          [role.code, permissionCode],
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
