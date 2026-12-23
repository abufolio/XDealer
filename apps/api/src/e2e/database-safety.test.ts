import { describe, expect, it } from 'vitest';

import type { AppConfig } from '../config/env.js';
import {
  DISPOSABLE_DATABASE_COMMENT,
  DISPOSABLE_DATABASE_NAME,
  normalizeServerAddress,
  validateConnectedE2eDatabase,
  validateE2ePreconditions,
  type ConnectedE2eDatabaseRow,
  type E2eDatabaseExpectations,
  type E2eEnvironment,
} from './database-safety.js';

const CONFIG = {
  nodeEnv: 'test',
  host: '127.0.0.1',
  database: {
    url: 'postgresql://xdealer:dev-password@127.0.0.1:5439/xdealer_e2e?schema=public',
  },
} as unknown as AppConfig;

const ENV: E2eEnvironment = {
  E2E_ALLOW_DESTRUCTIVE: '1',
  E2E_DATABASE_SERVER_PORT: '5432',
  E2E_DATABASE_HOST_PORT: '5439',
  E2E_DATABASE_SERVER_ADDRESSES: '172.17.0.2',
  E2E_LOCAL_TRANSPORT: 'docker-loopback-bridge',
};

const ROW: ConnectedE2eDatabaseRow = {
  database: DISPOSABLE_DATABASE_NAME,
  address: '172.17.0.2/32',
  port: 5432,
  comment: DISPOSABLE_DATABASE_COMMENT,
  seeded_users: '2',
};

function expectations(overrides: Partial<E2eDatabaseExpectations> = {}): E2eDatabaseExpectations {
  return {
    databaseName: DISPOSABLE_DATABASE_NAME,
    serverPort: 5432,
    hostPort: 5439,
    serverAddresses: ['172.17.0.2'],
    allowDockerLoopbackBridge: true,
    requireSeededUsers: true,
    ...overrides,
  };
}

describe('E2E database preconditions', () => {
  it('accepts the local loopback URL and explicit Docker bridge transport', () => {
    const result = validateE2ePreconditions(CONFIG, ENV);
    expect(result).toMatchObject({
      databaseName: DISPOSABLE_DATABASE_NAME,
      serverPort: 5432,
      hostPort: 5439,
      serverAddresses: ['172.17.0.2'],
      allowDockerLoopbackBridge: true,
      requireSeededUsers: true,
    });
  });

  it('rejects production', () => {
    const config = { ...CONFIG, nodeEnv: 'production' } as AppConfig;
    expect(() => validateE2ePreconditions(config, ENV)).toThrow(/production/i);
  });

  it('rejects a non-loopback API bind host', () => {
    const config = { ...CONFIG, host: '0.0.0.0' } as AppConfig;
    expect(() => validateE2ePreconditions(config, ENV)).toThrow(/loopback/i);
  });

  it('requires the explicit destructive opt-in', () => {
    expect(() => validateE2ePreconditions(CONFIG, { ...ENV, E2E_ALLOW_DESTRUCTIVE: undefined })).toThrow(
      /E2E_ALLOW_DESTRUCTIVE/,
    );
    expect(() => validateE2ePreconditions(CONFIG, { ...ENV, E2E_ALLOW_DESTRUCTIVE: '0' })).toThrow(
      /E2E_ALLOW_DESTRUCTIVE/,
    );
  });

  it('rejects a non-loopback DATABASE_URL host', () => {
    const config = {
      ...CONFIG,
      database: {
        url: 'postgresql://xdealer:dev-password@10.20.30.40:5439/xdealer_e2e?schema=public',
      },
    } as AppConfig;
    expect(() => validateE2ePreconditions(config, ENV)).toThrow(/host must be loopback/i);
  });

  it('rejects a non-disposable database name', () => {
    const config = {
      ...CONFIG,
      database: {
        url: 'postgresql://xdealer:dev-password@127.0.0.1:5439/xdealer?schema=public',
      },
    } as AppConfig;
    expect(() => validateE2ePreconditions(config, ENV)).toThrow(/not disposable/i);
  });

  it('requires the expected server port', () => {
    expect(() =>
      validateE2ePreconditions(CONFIG, { ...ENV, E2E_DATABASE_SERVER_PORT: undefined }),
    ).toThrow(/E2E_DATABASE_SERVER_PORT/);
    expect(() =>
      validateE2ePreconditions(CONFIG, { ...ENV, E2E_DATABASE_SERVER_PORT: 'abc' }),
    ).toThrow(/TCP port/i);
  });

  it('requires the URL port to match the expected loopback host port', () => {
    expect(() =>
      validateE2ePreconditions(CONFIG, { ...ENV, E2E_DATABASE_HOST_PORT: '5440' }),
    ).toThrow(/does not match/i);
  });

  it('rejects an unknown local transport', () => {
    expect(() =>
      validateE2ePreconditions(CONFIG, { ...ENV, E2E_LOCAL_TRANSPORT: 'trusted-network' }),
    ).toThrow(/not supported/i);
  });

  it('requires the expected server addresses', () => {
    expect(() =>
      validateE2ePreconditions(CONFIG, { ...ENV, E2E_DATABASE_SERVER_ADDRESSES: undefined }),
    ).toThrow(/E2E_DATABASE_SERVER_ADDRESSES/);
    expect(() =>
      validateE2ePreconditions(CONFIG, { ...ENV, E2E_DATABASE_SERVER_ADDRESSES: 'not-an-ip' }),
    ).toThrow(/invalid IP/i);
  });
});

describe('connected PostgreSQL identity validation', () => {
  it('accepts the verified pinned Docker bridge address, port, marker and users', () => {
    expect(() => validateConnectedE2eDatabase(ROW, expectations())).not.toThrow();
  });

  it('fails closed when inet_server_addr() is NULL', () => {
    expect(() =>
      validateConnectedE2eDatabase({ ...ROW, address: null }, expectations()),
    ).toThrow(/address is unknown/i);
  });

  it('rejects a non-loopback server without the explicit local transport', () => {
    expect(() =>
      validateConnectedE2eDatabase(
        ROW,
        expectations({ allowDockerLoopbackBridge: false }),
      ),
    ).toThrow(/not on loopback/i);
  });

  it('rejects a public address even when the Docker transport flag is set', () => {
    expect(() =>
      validateConnectedE2eDatabase(
        { ...ROW, address: '203.0.113.10' },
        expectations({ serverAddresses: ['203.0.113.10'] }),
      ),
    ).toThrow(/not on loopback/i);
  });

  it('accepts a verified loopback server address', () => {
    expect(() =>
      validateConnectedE2eDatabase(
        { ...ROW, address: '127.0.0.1/32' },
        expectations({
          serverAddresses: ['127.0.0.1'],
          allowDockerLoopbackBridge: false,
        }),
      ),
    ).not.toThrow();
    expect(() =>
      validateConnectedE2eDatabase(
        { ...ROW, address: '::1/128' },
        expectations({
          serverAddresses: ['::1'],
          allowDockerLoopbackBridge: false,
        }),
      ),
    ).not.toThrow();
  });

  it('rejects a loopback server address that is not in the verified expected list', () => {
    expect(() =>
      validateConnectedE2eDatabase(
        { ...ROW, address: '127.0.0.1/32' },
        expectations({ serverAddresses: ['172.17.0.2'] }),
      ),
    ).toThrow(/not the verified expected address/i);
  });

  it('rejects a wrong server address even when private', () => {
    expect(() =>
      validateConnectedE2eDatabase(
        { ...ROW, address: '172.17.0.3/32' },
        expectations({ serverAddresses: ['172.17.0.2'] }),
      ),
    ).toThrow(/not the verified expected address/i);
  });

  it('requires a known port and the expected port', () => {
    expect(() => validateConnectedE2eDatabase({ ...ROW, port: null }, expectations())).toThrow(
      /port could not be determined/i,
    );
    expect(() => validateConnectedE2eDatabase({ ...ROW, port: 5433 }, expectations())).toThrow(
      /port does not match/i,
    );
  });

  it('rejects a database without the disposable marker', () => {
    expect(() =>
      validateConnectedE2eDatabase({ ...ROW, comment: null }, expectations()),
    ).toThrow(/not marked disposable/i);
    expect(() =>
      validateConnectedE2eDatabase({ ...ROW, comment: 'production' }, expectations()),
    ).toThrow(/not marked disposable/i);
  });

  it('rejects a different connected database name', () => {
    expect(() =>
      validateConnectedE2eDatabase({ ...ROW, database: 'xdealer' }, expectations()),
    ).toThrow(/database name does not match/i);
  });

  it('requires both seed users unless explicitly running before baseline seeding', () => {
    expect(() =>
      validateConnectedE2eDatabase({ ...ROW, seeded_users: '1' }, expectations()),
    ).toThrow(/seed users/i);
    expect(() =>
      validateConnectedE2eDatabase(
        { ...ROW, seeded_users: '0' },
        expectations({ requireSeededUsers: false }),
      ),
    ).not.toThrow();
  });

  it('normalizes common inet_server_addr() text forms', () => {
    expect(normalizeServerAddress('172.17.0.2/32')).toBe('172.17.0.2');
    expect(normalizeServerAddress('127.0.0.1/32')).toBe('127.0.0.1');
    expect(normalizeServerAddress('::1/128')).toBe('::1');
    expect(normalizeServerAddress('[::1]/128')).toBe('::1');
    expect(normalizeServerAddress('::ffff:127.0.0.1')).toBe('127.0.0.1');
    expect(normalizeServerAddress('')).toBeNull();
    expect(normalizeServerAddress('not-an-ip')).toBeNull();
  });
});
