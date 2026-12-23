import { isIP } from 'node:net';

import { Pool } from 'pg';

import type { AppConfig } from '../config/env.js';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
export const DISPOSABLE_DATABASE_NAME = 'xdealer_e2e';
export const DISPOSABLE_DATABASE_COMMENT = 'xdealer-e2e-disposable';
export const SEEDED_STORE_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const SEEDED_DEALER_USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

export interface ConnectedE2eDatabaseRow {
  readonly database: string;
  readonly address: string | null;
  readonly port: number | null;
  readonly comment: string | null;
  readonly seeded_users: string;
}

export interface E2eDatabaseExpectations {
  readonly databaseName: string;
  readonly serverPort: number;
  readonly hostPort: number;
  readonly serverAddresses: readonly string[];
  readonly allowDockerLoopbackBridge: boolean;
  readonly requireSeededUsers: boolean;
}

export type E2eEnvironment = Readonly<Record<string, string | undefined>>;

function isLoopbackHostname(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase());
}

/**
 * Normalize an `inet_server_addr()` text value by removing the CIDR mask,
 * brackets and the IPv4-mapped IPv6 prefix. Returns null for invalid input.
 */
export function normalizeServerAddress(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === '') {
    return null;
  }
  const withoutMask = trimmed.split('/')[0] ?? '';
  const unbracketed =
    withoutMask.startsWith('[') && withoutMask.endsWith(']')
      ? withoutMask.slice(1, -1)
      : withoutMask;
  const mapped = unbracketed.startsWith('::ffff:')
    ? unbracketed.slice('::ffff:'.length)
    : unbracketed;
  if (isIP(mapped) === 0) {
    return null;
  }
  return mapped;
}

function isLoopbackServerAddress(address: string): boolean {
  if (isIP(address) === 4) {
    return address.startsWith('127.');
  }
  return address === '::1';
}

function isPrivateIpv4(address: string): boolean {
  if (isIP(address) !== 4) {
    return false;
  }
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }
  const [first, second] = parts;
  return (
    first === 10 ||
    (first === 172 && second !== undefined && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
  );
}

function parseRequiredPort(raw: string | undefined, name: string): number {
  if (raw === undefined || !/^\d+$/.test(raw.trim())) {
    throw new Error(`${name} is required and must be a TCP port.`);
  }
  const port = Number(raw.trim());
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} is not a valid TCP port.`);
  }
  return port;
}

function parseExpectedAddresses(raw: string | undefined): string[] {
  if (raw === undefined || raw.trim() === '') {
    throw new Error('E2E_DATABASE_SERVER_ADDRESSES is required.');
  }
  const entries: string[] = [];
  for (const entry of raw.split(',')) {
    const normalized = normalizeServerAddress(entry);
    if (normalized === null) {
      throw new Error('E2E_DATABASE_SERVER_ADDRESSES has an invalid IP address.');
    }
    entries.push(normalized);
  }
  if (entries.length === 0) {
    throw new Error('E2E_DATABASE_SERVER_ADDRESSES has no valid IP address.');
  }
  return entries;
}

/**
 * Validate the static, pre-connection E2E safety preconditions.
 * Fails closed on production, non-loopback hosts, missing destructive opt-in,
 * non-disposable database names and missing/invalid expected endpoints.
 */
export function validateE2ePreconditions(
  config: AppConfig,
  env: E2eEnvironment,
): E2eDatabaseExpectations {
  if (config.nodeEnv === 'production') {
    throw new Error('E2E bootstrap is not allowed in production.');
  }
  if (!isLoopbackHostname(config.host)) {
    throw new Error('E2E API host must be loopback.');
  }
  if (env.E2E_ALLOW_DESTRUCTIVE !== '1') {
    throw new Error('E2E destructive database access requires E2E_ALLOW_DESTRUCTIVE=1.');
  }

  let url: URL;
  try {
    url = new URL(config.database.url);
  } catch {
    throw new Error('E2E DATABASE_URL is invalid.');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error('E2E DATABASE_URL must be PostgreSQL.');
  }
  if (!isLoopbackHostname(url.hostname)) {
    throw new Error('E2E DATABASE_URL host must be loopback.');
  }
  const databaseName = env.E2E_DATABASE_NAME ?? DISPOSABLE_DATABASE_NAME;
  if (databaseName !== DISPOSABLE_DATABASE_NAME) {
    throw new Error('E2E database name must be disposable.');
  }
  if (url.pathname.replace(/^\//, '').split('?')[0] !== databaseName) {
    throw new Error('E2E DATABASE_URL database name is not disposable.');
  }

  const serverPort = parseRequiredPort(env.E2E_DATABASE_SERVER_PORT, 'E2E_DATABASE_SERVER_PORT');
  const hostPort = parseRequiredPort(env.E2E_DATABASE_HOST_PORT, 'E2E_DATABASE_HOST_PORT');
  if (url.port !== String(hostPort)) {
    throw new Error('E2E DATABASE_URL port does not match E2E_DATABASE_HOST_PORT.');
  }

  const transport = env.E2E_LOCAL_TRANSPORT ?? '';
  if (transport !== '' && transport !== 'docker-loopback-bridge') {
    throw new Error('E2E_LOCAL_TRANSPORT is not supported.');
  }

  return {
    databaseName,
    serverPort,
    hostPort,
    serverAddresses: parseExpectedAddresses(env.E2E_DATABASE_SERVER_ADDRESSES),
    allowDockerLoopbackBridge: transport === 'docker-loopback-bridge',
    requireSeededUsers: true,
  };
}

/**
 * Validate the identity of the actually connected PostgreSQL server.
 *
 * - `inet_server_addr()` NULL fails closed. A local Unix-socket transport is
 *   not enabled.
 * - A loopback server address is accepted only when it matches one of the
 *   configured expected addresses.
 * - A non-loopback address is accepted only when the explicit
 *   `docker-loopback-bridge` local transport is configured, the address is a
 *   pinned private IPv4 address and the URL host stayed loopback (validated
 *   before connecting).
 * - The server port must match the configured expected server port.
 * - The disposable database name, marker comment and seed users are required.
 */
export function validateConnectedE2eDatabase(
  row: ConnectedE2eDatabaseRow | undefined,
  expectations: E2eDatabaseExpectations,
): void {
  if (row === undefined) {
    throw new Error('E2E database identity check failed.');
  }
  if (row.database !== expectations.databaseName) {
    throw new Error('Connected E2E database name does not match.');
  }
  if (row.comment !== DISPOSABLE_DATABASE_COMMENT) {
    throw new Error('Connected database is not marked disposable.');
  }
  if (row.address === null || row.address.trim() === '') {
    throw new Error('Connected PostgreSQL server address is unknown.');
  }
  const address = normalizeServerAddress(row.address);
  if (address === null) {
    throw new Error('Connected PostgreSQL server address is invalid.');
  }
  if (!expectations.serverAddresses.includes(address)) {
    throw new Error('Connected PostgreSQL server address is not the verified expected address.');
  }
  if (isLoopbackServerAddress(address)) {
    // Verified loopback transport.
  } else if (
    expectations.allowDockerLoopbackBridge &&
    isPrivateIpv4(address)
  ) {
    // Explicitly verified local Docker bridge transport. The database URL
    // host and port were already verified as loopback before connecting.
  } else {
    throw new Error('Connected PostgreSQL server is not on loopback.');
  }
  if (row.port === null) {
    throw new Error('Connected PostgreSQL server port could not be determined.');
  }
  if (row.port !== expectations.serverPort) {
    throw new Error('Connected PostgreSQL server port does not match the expected port.');
  }
  if (expectations.requireSeededUsers && row.seeded_users !== '2') {
    throw new Error('Connected database does not contain the E2E seed users.');
  }
}

async function readDatabaseIdentity(
  pool: Pool,
): Promise<ConnectedE2eDatabaseRow | undefined> {
  const result = await pool.query<ConnectedE2eDatabaseRow>(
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
  return result.rows[0];
}

export interface VerifiedDatabaseOptions {
  readonly requireSeededUsers: boolean;
}

/**
 * Verify the E2E safety contract and return a live single-connection pool.
 * The caller owns the pool and must close it.
 */
export async function connectVerifiedE2eDatabase(
  config: AppConfig,
  env: E2eEnvironment,
  options: VerifiedDatabaseOptions = { requireSeededUsers: true },
): Promise<Pool> {
  const expectations: E2eDatabaseExpectations = {
    ...validateE2ePreconditions(config, env),
    requireSeededUsers: options.requireSeededUsers,
  };
  const pool = new Pool({ connectionString: config.database.url, max: 1 });
  try {
    const row = await readDatabaseIdentity(pool);
    validateConnectedE2eDatabase(row, expectations);
    return pool;
  } catch (error) {
    await pool.end();
    throw error;
  }
}

export async function assertDisposableE2eDatabase(
  config: AppConfig,
  env: E2eEnvironment = process.env,
): Promise<void> {
  const pool = await connectVerifiedE2eDatabase(config, env, { requireSeededUsers: true });
  await pool.end();
}
