import { Pool } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConfigValidationError, validateConfig } from '../config/env.js';
import { PrismaService } from './prisma.service.js';

const ENV: Record<string, string> = {
  NODE_ENV: 'development',
  PORT: '4000',
  API_BASE_URL: 'http://localhost:4000',
  WEB_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
  DATABASE_POOL_SIZE: '6',
};

function spyOnPoolEnd() {
  return vi.spyOn(Pool.prototype as unknown as { end: () => Promise<void> }, 'end');
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PrismaService', () => {
  it('does not expose the earlier destroy hook that closed the pool before HTTP drain', () => {
    const service = new PrismaService(validateConfig(ENV));

    expect('onModuleDestroy' in service).toBe(false);
    expect(typeof service.onApplicationShutdown).toBe('function');
  });

  it('uses the validated database configuration', () => {
    const config = validateConfig(ENV);

    expect(config.database.url).toBe(ENV['DATABASE_URL']);
    expect(config.database.poolSize).toBe(6);
  });

  it('requires DATABASE_URL before the service can be constructed', () => {
    const env = { ...ENV };
    delete env['DATABASE_URL'];

    expect(() => validateConfig(env)).toThrow(ConfigValidationError);
  });

  it('disconnects Prisma and closes the pool on application shutdown', async () => {
    const poolEnd = spyOnPoolEnd().mockResolvedValue(undefined);
    const service = new PrismaService(validateConfig(ENV));
    const disconnect = vi.fn().mockResolvedValue(undefined);
    (service as unknown as { $disconnect: () => Promise<void> }).$disconnect = disconnect;

    await service.onApplicationShutdown();

    expect(disconnect).toHaveBeenCalledOnce();
    expect(poolEnd).toHaveBeenCalledOnce();
  });

  it('closes the pool even when the Prisma disconnect fails', async () => {
    const poolEnd = spyOnPoolEnd().mockResolvedValue(undefined);
    const service = new PrismaService(validateConfig(ENV));
    (service as unknown as { $disconnect: () => Promise<void> }).$disconnect = vi
      .fn()
      .mockRejectedValue(new Error('disconnect failed'));

    await expect(service.onApplicationShutdown()).rejects.toThrow('disconnect failed');
    expect(poolEnd).toHaveBeenCalledOnce();
  });

  it('shuts down cleanly without opening a real database connection', async () => {
    const service = new PrismaService(validateConfig(ENV));

    await expect(service.onApplicationShutdown()).resolves.toBeUndefined();
  });
});
