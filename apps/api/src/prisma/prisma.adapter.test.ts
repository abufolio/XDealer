import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';

const { adapterInputs } = vi.hoisted(() => ({ adapterInputs: [] as unknown[] }));

vi.mock('@prisma/adapter-pg', () => ({
  PrismaPg: class {
    readonly provider = 'postgres';
    readonly adapterName = 'pg';
    constructor(pool: unknown) {
      adapterInputs.push(pool);
    }
  },
}));

import { validateConfig } from '../config/env.js';
import { PrismaService } from './prisma.service.js';

const ENV: Record<string, string> = {
  NODE_ENV: 'development',
  PORT: '4000',
  API_BASE_URL: 'http://localhost:4000',
  WEB_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
  DATABASE_POOL_SIZE: '7',
};

describe('PrismaService adapter configuration', () => {
  it('passes a pg Pool built from DATABASE_URL and DATABASE_POOL_SIZE to the adapter', async () => {
    adapterInputs.length = 0;
    const config = validateConfig(ENV);

    new PrismaService(config);

    const pool = adapterInputs[0] as Pool;
    expect(pool.options.connectionString).toBe(ENV['DATABASE_URL']);
    expect(pool.options.max).toBe(7);
    await pool.end();
  });
});
