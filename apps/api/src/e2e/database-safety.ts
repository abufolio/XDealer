import { Pool } from 'pg';

import type { AppConfig } from '../config/env.js';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const DISPOSABLE_DATABASE_NAME = process.env.E2E_DATABASE_NAME ?? 'xdealer_e2e';
const DISPOSABLE_DATABASE_COMMENT = 'xdealer-e2e-disposable';
const SEEDED_STORE_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SEEDED_DEALER_USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

export async function assertDisposableE2eDatabase(config: AppConfig): Promise<void> {
  if (config.nodeEnv === 'production') {
    throw new Error('E2E bootstrap is not allowed in production.');
  }
  if (!LOOPBACK_HOSTS.has(config.host)) {
    throw new Error('E2E API host must be loopback.');
  }
  if (process.env.E2E_ALLOW_DESTRUCTIVE !== '1') {
    throw new Error('E2E destructive database access requires E2E_ALLOW_DESTRUCTIVE=1.');
  }

  let url: URL;
  try {
    url = new URL(config.database.url);
  } catch {
    throw new Error('E2E DATABASE_URL is invalid.');
  }
  if (!LOOPBACK_HOSTS.has(url.hostname)) {
    throw new Error('E2E DATABASE_URL host must be loopback.');
  }
  if (url.pathname.replace(/^\//, '').split('?')[0] !== DISPOSABLE_DATABASE_NAME) {
    throw new Error('E2E DATABASE_URL database name is not disposable.');
  }

  const pool = new Pool({ connectionString: config.database.url, max: 1 });
  try {
    const result = await pool.query<{
      database: string;
      address: string | null;
      port: number | null;
      comment: string | null;
      seeded_users: string;
    }>(
      `SELECT current_database() AS database,
              inet_server_addr()::text AS address,
              inet_server_port() AS port,
              (SELECT shobj_description(d.oid, 'pg_database')
                 FROM pg_database d
                WHERE d.datname = current_database()) AS comment,
              (SELECT count(*)::text
                 FROM users
                WHERE id IN ($1::uuid, $2::uuid)) AS seeded_users`,
      [SEEDED_STORE_USER_ID, SEEDED_DEALER_USER_ID],
    );
    const row = result.rows[0];
    if (row === undefined) {
      throw new Error('E2E database identity check failed.');
    }
    if (row.database !== DISPOSABLE_DATABASE_NAME) {
      throw new Error('Connected E2E database name does not match.');
    }
    if (row.address !== null && !LOOPBACK_HOSTS.has(row.address)) {
      throw new Error('Connected PostgreSQL server is not on loopback.');
    }
    if (row.port === null) {
      throw new Error('Connected PostgreSQL server port could not be determined.');
    }
    if (row.comment !== DISPOSABLE_DATABASE_COMMENT) {
      throw new Error('Connected database is not marked disposable.');
    }
    if (row.seeded_users !== '2') {
      throw new Error('Connected database does not contain the E2E seed users.');
    }
  } finally {
    await pool.end();
  }
}