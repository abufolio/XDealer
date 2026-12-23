import 'reflect-metadata';

import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { describe, beforeAll, afterAll, beforeEach, it, expect } from 'vitest';

import { loadConfig } from '../config/env.js';
import { OtpCleanupService } from './otp-cleanup.service.js';
import { OtpRepository } from './otp.repository.js';
import { PostgresOtpRateLimiter } from './otp-rate-limiter.js';
import { systemClock } from '../common/clock.js';

const DATABASE_URL = process.env.DATABASE_URL ?? '';
if (DATABASE_URL.length === 0) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

const HMAC_KEY = 'ychkX817TnZdQPEf1NNZpilvJB8hkYvFGfz9Hi6HksA';

function makeClient(): PrismaClient {
  const pool = new Pool({ connectionString: DATABASE_URL, max: 4 });
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

describe('OTP rate limiting PostgreSQL integration', () => {
  let prisma: PrismaClient;
  let limiter: PostgresOtpRateLimiter;

  beforeAll(async () => {
    loadConfig({
      ...process.env,
      NODE_ENV: 'development',
      PORT: '4000',
      API_BASE_URL: 'http://localhost:4000',
      WEB_BASE_URL: 'http://localhost:3000',
      CORS_ORIGINS: 'http://localhost:3000',
      DATABASE_URL,
      OTP_SECRET: 'test-secret-abcdefghijklmnopqrstuvwxyz1234',
      OTP_KEY_VERSION: '1',
      OTP_RATE_LIMIT_HMAC_KEY: HMAC_KEY,
      OTP_RATE_LIMIT_HMAC_KEY_VERSION: '1',
    } as Record<string, string>);
    prisma = makeClient();
    limiter = new PostgresOtpRateLimiter(prisma as never, HMAC_KEY, 1);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "otp_rate_limit_attempts" CASCADE');
  });

  it('accepts five requests per phone then rejects the sixth', async () => {
    const phone = '+998901234567';
    for (let i = 0; i < 5; i += 1) {
      const result = await limiter.checkAndRecord({ phone, ip: '127.0.0.1' });
      expect(result.accepted).toBe(true);
    }
    const limited = await limiter.checkAndRecord({ phone, ip: '127.0.0.1' });
    expect(limited.accepted).toBe(false);
    if (!limited.accepted && 'reason' in limited) {
      expect(limited.reason).toBe('phone_limit');
    }
    if (!limited.accepted && 'retryAfterSeconds' in limited) {
      expect(limited.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    }
  });

  it('rejects the twenty-first request from one IP across distinct phones', async () => {
    for (let i = 0; i < 20; i += 1) {
      const phone = `+9989000000${String(i).padStart(2, '0')}`;
      const result = await limiter.checkAndRecord({ phone, ip: '127.0.0.1' });
      expect(result.accepted).toBe(true);
    }
    const limited = await limiter.checkAndRecord({ phone: '+998900000099', ip: '127.0.0.1' });
    expect(limited.accepted).toBe(false);
    if (!limited.accepted && 'reason' in limited) {
      expect(limited.reason).toBe('ip_limit');
    }
  });

  it('does not exceed the phone limit under concurrency', async () => {
    const phone = '+998901234568';
    const results = await Promise.all(
      Array.from({ length: 10 }, () => limiter.checkAndRecord({ phone, ip: '127.0.0.2' })),
    );
    const accepted = results.filter((result) => result.accepted).length;
    expect(accepted).toBe(5);
  });

  it('fails closed for a missing or invalid client IP', async () => {
    const missing = await limiter.checkAndRecord({ phone: '+998901234569' });
    expect(missing).toEqual({ accepted: false, reason: 'invalid_identity' });

    const invalid = await limiter.checkAndRecord({ phone: '+998901234569', ip: 'not-an-ip' });
    expect(invalid).toEqual({ accepted: false, reason: 'invalid_identity' });
  });

  it('stores keyed HMAC identifiers only', async () => {
    await limiter.checkAndRecord({ phone: '+998901234570', ip: '127.0.0.3' });
    const rows = await prisma.otpRateLimitAttempt.findMany();
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.identifierHash).toMatch(/^[0-9a-f]{64}$/);
      expect(row.identifierHash).not.toContain('+998901234570');
    }
  });

  it('cleans up rate-limit rows older than five minutes', async () => {
    await prisma.otpRateLimitAttempt.create({
      data: {
        scope: 'phone',
        identifierHash: 'a'.repeat(64),
        keyVersion: 1,
        attemptedAt: new Date(Date.now() - 6 * 60 * 1000),
      },
    });
    await prisma.otpRateLimitAttempt.create({
      data: {
        scope: 'ip',
        identifierHash: 'b'.repeat(64),
        keyVersion: 1,
        attemptedAt: new Date(),
      },
    });

    const repository = new OtpRepository(prisma as never);
    const cleanup = new OtpCleanupService(repository, systemClock);
    const report = await cleanup.cleanup({ batchSize: 100, maxBatches: 10 });
    expect(report.deletedRateLimitAttempts).toBeGreaterThanOrEqual(1);

    const remaining = await prisma.otpRateLimitAttempt.count();
    expect(remaining).toBe(1);
  });
});
