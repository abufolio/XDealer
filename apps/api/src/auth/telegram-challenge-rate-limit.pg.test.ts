import 'reflect-metadata';

import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { describe, beforeAll, afterAll, beforeEach, it, expect } from 'vitest';

import { loadConfig } from '../config/env.js';
import { PostgresTelegramChallengeRateLimiter } from './telegram-challenge-rate-limiter.js';
import { RateLimitedException } from '../common/rate-limit.exception.js';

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

describe('Telegram challenge rate limiting PostgreSQL integration', () => {
  let prisma: PrismaClient;
  let limiter: PostgresTelegramChallengeRateLimiter;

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
    limiter = new PostgresTelegramChallengeRateLimiter(prisma as never, HMAC_KEY, 1);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "otp_rate_limit_attempts"');
  });

  it('accepts five requests per phone then rejects the sixth', async () => {
    const phone = '+998901234567';
    for (let i = 0; i < 5; i += 1) {
      await expect(limiter.consume(phone)).resolves.toBeUndefined();
    }
    await expect(limiter.consume(phone)).rejects.toBeInstanceOf(RateLimitedException);
  });

  it('isolates distinct phones', async () => {
    for (let i = 0; i < 5; i += 1) {
      await limiter.consume(`+9989000000${String(i).padStart(2, '0')}`);
    }
    await expect(limiter.consume('+998900000099')).resolves.toBeUndefined();
  });
});