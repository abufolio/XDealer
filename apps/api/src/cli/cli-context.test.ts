import 'reflect-metadata';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PlatformOperatorBootstrapService } from '../admin/platform-operator.bootstrap.js';
import { createCliApplicationContext } from '../app.factory.js';
import { OtpCleanupService } from '../auth/otp-cleanup.service.js';
import { loadConfig } from '../config/env.js';

const TEST_ENV = {
  NODE_ENV: 'test',
  PORT: '4000',
  API_BASE_URL: 'http://127.0.0.1:4000',
  WEB_BASE_URL: 'http://127.0.0.1:3000',
  CORS_ORIGINS: 'http://127.0.0.1:3000',
  DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/xdealer?schema=public',
  DATABASE_POOL_SIZE: '2',
  LOG_LEVEL: 'silent',
} as const;

describe('CLI application contexts', () => {
  beforeAll(() => {
    loadConfig(TEST_ENV);
  });

  it('resolves the Super Admin bootstrap provider without an HTTP server', async () => {
    const app = await createCliApplicationContext();
    try {
      expect(app.get(PlatformOperatorBootstrapService)).toBeInstanceOf(
        PlatformOperatorBootstrapService,
      );
      expect('getHttpServer' in app).toBe(false);
      expect('listen' in app).toBe(false);
    } finally {
      await app.close();
    }
  });

  it('resolves the OTP cleanup provider without an HTTP server', async () => {
    const app = await createCliApplicationContext();
    try {
      expect(app.get(OtpCleanupService)).toBeInstanceOf(OtpCleanupService);
      expect('getHttpServer' in app).toBe(false);
      expect('listen' in app).toBe(false);
    } finally {
      await app.close();
    }
  });
});
