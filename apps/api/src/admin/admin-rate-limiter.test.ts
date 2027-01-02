import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { RateLimitedException } from '../common/rate-limit.exception.js';
import type { AppConfig } from '../config/env.js';
import {
  ADMIN_RATE_LIMIT_MAX_REQUESTS,
  ADMIN_RATE_LIMIT_WINDOW_MS,
  InMemoryAdminRateLimiter,
  UnavailableAdminRateLimiter,
  createAdminRateLimiter,
} from './admin-rate-limiter.js';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

function catchError(action: () => void): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('ODR-ADMIN-08 InMemoryAdminRateLimiter', () => {
  it('uses the approved 300 requests per minute policy', () => {
    expect(ADMIN_RATE_LIMIT_MAX_REQUESTS).toBe(300);
    expect(ADMIN_RATE_LIMIT_WINDOW_MS).toBe(60_000);
  });

  it('allows the first request and requests through the 300th', () => {
    const limiter = new InMemoryAdminRateLimiter(() => new Date(1_000_000));
    expect(() => limiter.consume(USER_A)).not.toThrow();
    for (let index = 1; index < 300; index += 1) {
      expect(() => limiter.consume(USER_A)).not.toThrow();
    }
  });

  it('rejects the 301st request with HTTP 429 RATE_LIMITED and Retry-After', () => {
    let now = 1_000_000;
    const limiter = new InMemoryAdminRateLimiter(() => new Date(now));
    for (let index = 0; index < 300; index += 1) {
      limiter.consume(USER_A);
    }
    now += 10_000;

    const caught = catchError(() => limiter.consume(USER_A));
    expect(caught).toBeInstanceOf(RateLimitedException);
    const rateLimited = caught as RateLimitedException;
    expect(rateLimited.getStatus()).toBe(429);
    expect(rateLimited.getResponse()).toEqual({ code: 'RATE_LIMITED' });
    expect(Number.isInteger(rateLimited.retryAfterSeconds)).toBe(true);
    expect(rateLimited.retryAfterSeconds).toBeGreaterThan(0);
    expect(rateLimited.retryAfterSeconds).toBe(50);
  });

  it('keeps rejecting additional excess requests and never extends the window', () => {
    let now = 2_000_000;
    const limiter = new InMemoryAdminRateLimiter(() => new Date(now));
    for (let index = 0; index < 300; index += 1) {
      limiter.consume(USER_A);
    }
    for (let extra = 0; extra < 5; extra += 1) {
      now += 1_000;
      const caught = catchError(() => limiter.consume(USER_A));
      expect(caught).toBeInstanceOf(RateLimitedException);
    }
    // Excess requests are not recorded, so the budget still recovers 60s after
    // the original 300th request.
    now = 2_000_000 + 60_000;
    expect(() => limiter.consume(USER_A)).not.toThrow();
  });

  it('recovers the budget after the one-minute window', () => {
    let now = 3_000_000;
    const limiter = new InMemoryAdminRateLimiter(() => new Date(now));
    for (let index = 0; index < 300; index += 1) {
      limiter.consume(USER_A);
    }
    expect(() => limiter.consume(USER_A)).toThrow(RateLimitedException);
    now += 59_999;
    expect(() => limiter.consume(USER_A)).toThrow(RateLimitedException);
    now += 1;
    expect(() => limiter.consume(USER_A)).not.toThrow();
  });

  it('keeps independent budgets per authenticated user', () => {
    const limiter = new InMemoryAdminRateLimiter(() => new Date(4_000_000));
    for (let index = 0; index < 300; index += 1) {
      limiter.consume(USER_A);
    }
    expect(() => limiter.consume(USER_A)).toThrow(RateLimitedException);
    for (let index = 0; index < 300; index += 1) {
      expect(() => limiter.consume(USER_B)).not.toThrow();
    }
    expect(() => limiter.consume(USER_B)).toThrow(RateLimitedException);
  });

  it('handles concurrent consumption without exceeding the shared budget', async () => {
    const limiter = new InMemoryAdminRateLimiter(() => new Date(5_000_000));
    const results = await Promise.all(
      Array.from({ length: 350 }, async () => {
        try {
          limiter.consume(USER_A);
          return 'allowed';
        } catch {
          return 'limited';
        }
      }),
    );
    expect(results.filter((result) => result === 'allowed')).toHaveLength(300);
    expect(results.filter((result) => result === 'limited')).toHaveLength(50);
  });

  it('removes expired buckets so inactive users do not accumulate in memory', () => {
    let now = 6_000_000;
    const limiter = new InMemoryAdminRateLimiter(() => new Date(now));
    for (let index = 0; index < 5; index += 1) {
      limiter.consume(`aaaaaaaa-aaaa-4aaa-8aaa-00000000000${index}`);
    }
    limiter.consume(USER_A);
    expect(limiter.trackedKeyCount).toBe(6);
    now += 60_000;
    limiter.consume(USER_A);
    expect(limiter.trackedKeyCount).toBe(1);
  });

  it('fails closed for an invalid clock', () => {
    const limiter = new InMemoryAdminRateLimiter(() => new Date('invalid'));
    expect(() => limiter.consume(USER_A)).toThrow('Invalid clock value.');
  });

  it('fails closed for an invalid user identity without sharing a bucket', () => {
    const limiter = new InMemoryAdminRateLimiter(() => new Date(7_000_000));
    expect(() => limiter.consume('')).toThrow(RateLimitedException);
    expect(() => limiter.consume('not-a-uuid')).toThrow(RateLimitedException);
    expect(() => limiter.consume('+998901234567')).toThrow(RateLimitedException);
    expect(limiter.trackedKeyCount).toBe(0);
  });
});

describe('ODR-ADMIN-08 backend selection', () => {
  it('selects the in-memory limiter outside production', () => {
    const limiter = createAdminRateLimiter(
      { isProduction: false } as AppConfig,
      () => new Date(8_000_000),
    );
    expect(limiter).toBeInstanceOf(InMemoryAdminRateLimiter);
    expect(() => limiter.consume(USER_A)).not.toThrow();
  });

  it('never falls back to an in-memory limiter in production', () => {
    const limiter = createAdminRateLimiter(
      { isProduction: true } as AppConfig,
      () => new Date(8_000_000),
    );
    expect(limiter).toBeInstanceOf(UnavailableAdminRateLimiter);
    expect(() => limiter.consume(USER_A)).toThrow(RateLimitedException);
  });

  it('does not read client identity headers, IP or request body in the limiter or guard', () => {
    const limiterSource = readFileSync(
      fileURLToPath(new URL('./admin-rate-limiter.ts', import.meta.url)),
      'utf8',
    );
    const guardSource = readFileSync(
      fileURLToPath(new URL('./admin-rate-limit.guard.ts', import.meta.url)),
      'utf8',
    );
    const stripComments = (source: string): string =>
      source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(stripComments(limiterSource)).not.toMatch(/headers|x-forwarded-for|request\.body/i);
    expect(stripComments(guardSource)).not.toMatch(/headers|body|query|x-company-id/i);
    expect(stripComments(guardSource)).toContain('requireAuthContext');
  });
});
