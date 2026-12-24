import { describe, expect, it } from 'vitest';

import { loadConfig, parseOtpRateLimitHmacKey } from '../config/env.js';
import type { AppConfig } from '../config/env.js';
import { canonicalizeClientIp } from '../common/trusted-proxy.js';
import {
  OTP_PHONE_LIMIT,
  createOtpRateLimiter,
  hashOtpRateLimitIp,
  hashOtpRateLimitPhone,
  InMemoryOtpRateLimiter,
  PostgresOtpRateLimiter,
} from './otp-rate-limiter.js';

const VALID_KEY = 'ychkX817TnZdQPEf1NNZpilvJB8hkYvFGfz9Hi6HksA';

describe('OTP rate limit HMAC identifiers', () => {
  it('returns lowercase hex for phone and ip identifiers', () => {
    const phoneHash = hashOtpRateLimitPhone(VALID_KEY, '+998901234567');
    const ipHash = hashOtpRateLimitIp(VALID_KEY, '127.0.0.1');

    expect(phoneHash).toMatch(/^[0-9a-f]{64}$/);
    expect(ipHash).toMatch(/^[0-9a-f]{64}$/);
    expect(phoneHash).not.toContain('+998901234567');
    expect(ipHash).not.toContain('127.0.0.1');
  });

  it('keeps phone and ip domains distinct', () => {
    const phone = hashOtpRateLimitPhone(VALID_KEY, '1.2.3.4');
    const ip = hashOtpRateLimitIp(VALID_KEY, '1.2.3.4');
    expect(phone).not.toBe(ip);
  });

  it('changes with the input', () => {
    expect(hashOtpRateLimitPhone(VALID_KEY, '+998901234567')).not.toBe(
      hashOtpRateLimitPhone(VALID_KEY, '+998901234568'),
    );
  });
});

describe('client IP canonicalization', () => {
  it('accepts a plain IPv4 address', () => {
    expect(canonicalizeClientIp('127.0.0.1')).toBe('127.0.0.1');
  });

  it('normalizes IPv4-mapped IPv6 to IPv4', () => {
    expect(canonicalizeClientIp('::ffff:127.0.0.1')).toBe('127.0.0.1');
  });

  it('canonicalizes IPv6 textual forms', () => {
    expect(canonicalizeClientIp('2001:0db8:0000:0000:0000:0000:0000:0001')).toBe(
      '2001:db8::1',
    );
  });

  it('rejects missing, empty, padded or zone-scoped input', () => {
    expect(canonicalizeClientIp(undefined)).toBeNull();
    expect(canonicalizeClientIp('')).toBeNull();
    expect(canonicalizeClientIp(' 127.0.0.1')).toBeNull();
    expect(canonicalizeClientIp('127.0.0.1 ')).toBeNull();
    expect(canonicalizeClientIp('fe80::1%eth0')).toBeNull();
  });

  it('rejects malformed input', () => {
    expect(canonicalizeClientIp('not-an-ip')).toBeNull();
  });
});

describe('OTP rate limit HMAC key validation', () => {
  it('accepts a canonical 32-byte Base64URL key', () => {
    const result = parseOtpRateLimitHmacKey(VALID_KEY);
    expect(result.ok).toBe(true);
  });

  it('rejects the wrong length', () => {
    expect(parseOtpRateLimitHmacKey('AAAA').ok).toBe(false);
  });

  it('rejects non-canonical padding or alternate alphabet', () => {
    expect(parseOtpRateLimitHmacKey(`${VALID_KEY}=`).ok).toBe(false);
    expect(parseOtpRateLimitHmacKey(`+${VALID_KEY.slice(1)}`).ok).toBe(false);
  });

  it('throws when constructing a Postgres limiter with an invalid key', () => {
    expect(() => new PostgresOtpRateLimiter({} as never, 'short', 1)).toThrow();
    expect(() => new PostgresOtpRateLimiter({} as never, VALID_KEY, 0)).toThrow();
    expect(() => new PostgresOtpRateLimiter({} as never, VALID_KEY, 32768)).toThrow();
  });

  it('constructs with a valid key and version', () => {
    const limiter = new PostgresOtpRateLimiter({} as never, VALID_KEY, 1);
    expect(limiter).toBeDefined();
  });
});

describe('createOtpRateLimiter factory', () => {
  it('returns an in-memory limiter outside production', () => {
    const config = loadConfig({
      NODE_ENV: 'development',
      PORT: '4000',
      API_BASE_URL: 'http://localhost:4000',
      WEB_BASE_URL: 'http://localhost:3000',
      CORS_ORIGINS: 'http://localhost:3000',
      DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
    } as Record<string, string>);
    const limiter = createOtpRateLimiter(config, {} as never);
    expect(limiter).toBeInstanceOf(InMemoryOtpRateLimiter);
  });

  it('throws in production when the HMAC key is missing', () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      PORT: '4000',
      API_BASE_URL: 'https://api.xdealer.uz',
      WEB_BASE_URL: 'https://xdealer.uz',
      CORS_ORIGINS: 'https://xdealer.uz',
      DATABASE_URL: 'postgresql://xdealer:prod-password@db.internal:5432/xdealer?schema=public',
      TRUSTED_PROXY_CIDRS: '10.0.0.2',
      OTP_SECRET: 'test-secret-abcdefghijklmnopqrstuvwxyz1234',
      OTP_RATE_LIMIT_HMAC_KEY: VALID_KEY,
      OTP_RATE_LIMIT_HMAC_KEY_VERSION: '1',
      OTP_DELIVERY_PROVIDER: 'devsms',
      DEVSMS_API_TOKEN: 'test-token',
      DEVSMS_SERVICE_NAME: 'XDealer',
    } as Record<string, string>);
    // Remove key by building a config missing it is not possible after validation,
    // so instead assert createOtpRateLimiter throws on a tampered config object.
    const tampered = {
      ...config,
      otpRateLimit: { ...config.otpRateLimit, hmacKey: undefined, hmacKeyVersion: undefined },
    } as unknown as AppConfig;
    expect(() => createOtpRateLimiter(tampered, {} as never)).toThrow();
  });
});

describe('in-memory OTP rate limiter', () => {
  it('returns Retry-After when the phone limit is exceeded', async () => {
    const limiter = new InMemoryOtpRateLimiter(() => new Date('2026-12-23T00:00:00.000Z'));
    for (let i = 0; i < OTP_PHONE_LIMIT; i += 1) {
      const result = await limiter.checkAndRecord({ phone: '+998901234567', ip: '127.0.0.1' });
      expect(result.accepted).toBe(true);
    }
    const limited = await limiter.checkAndRecord({ phone: '+998901234567', ip: '127.0.0.1' });
    expect(limited.accepted).toBe(false);
    if (!limited.accepted && 'retryAfterSeconds' in limited) {
      expect(limited.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    }
  });

  it('returns invalid_identity for a missing IP in production-style strict input', async () => {
    const limiter = new InMemoryOtpRateLimiter();
    const result = await limiter.checkAndRecord({ phone: '+998901234567', ip: 'not-an-ip' });
    expect(result).toEqual({ accepted: false, reason: 'invalid_identity' });
  });

  it('does not expose sensitive values in the result', async () => {
    const limiter = new InMemoryOtpRateLimiter();
    const result = await limiter.checkAndRecord({ phone: '+998901234567', ip: '127.0.0.1' });
    expect(JSON.stringify(result)).not.toContain('+998901234567');
    expect(JSON.stringify(result)).not.toContain('127.0.0.1');
  });
});

describe('createOtpRateLimiter backend selection', () => {
  const VALID_KEY = 'ychkX817TnZdQPEf1NNZpilvJB8hkYvFGfz9Hi6HksA';

  function env(overrides: Record<string, string>): Record<string, string> {
    return {
      NODE_ENV: 'development',
      PORT: '4000',
      API_BASE_URL: 'http://localhost:4000',
      WEB_BASE_URL: 'http://localhost:3000',
      CORS_ORIGINS: 'http://localhost:3000',
      DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
      ...overrides,
    };
  }

  it('uses memory for development auto', () => {
    const config = loadConfig(env({}));
    const limiter = createOtpRateLimiter(config, {} as never);
    expect(limiter).toBeInstanceOf(InMemoryOtpRateLimiter);
  });

  it('uses memory for development memory', () => {
    const config = loadConfig(env({ OTP_RATE_LIMIT_BACKEND: 'memory' }));
    const limiter = createOtpRateLimiter(config, {} as never);
    expect(limiter).toBeInstanceOf(InMemoryOtpRateLimiter);
  });

  it('uses PostgreSQL for development postgres with a valid key', () => {
    const config = loadConfig(
      env({
        OTP_RATE_LIMIT_BACKEND: 'postgres',
        OTP_RATE_LIMIT_HMAC_KEY: VALID_KEY,
        OTP_RATE_LIMIT_HMAC_KEY_VERSION: '1',
      }),
    );
    const limiter = createOtpRateLimiter(config, {} as never);
    expect(limiter).toBeInstanceOf(PostgresOtpRateLimiter);
  });

  it('uses PostgreSQL for production auto', () => {
    const config = loadConfig(
      env({
        NODE_ENV: 'production',
        API_BASE_URL: 'https://api.xdealer.uz',
        WEB_BASE_URL: 'https://xdealer.uz',
        CORS_ORIGINS: 'https://xdealer.uz',
        DATABASE_URL: 'postgresql://xdealer:prod-password@db.internal:5432/xdealer?schema=public',
        TRUSTED_PROXY_CIDRS: '10.0.0.2',
        OTP_SECRET: 'test-secret-abcdefghijklmnopqrstuvwxyz1234',
        OTP_RATE_LIMIT_BACKEND: 'auto',
        OTP_RATE_LIMIT_HMAC_KEY: VALID_KEY,
        OTP_RATE_LIMIT_HMAC_KEY_VERSION: '1',
        OTP_DELIVERY_PROVIDER: 'devsms',
        DEVSMS_API_TOKEN: 'test-token',
        DEVSMS_SERVICE_NAME: 'XDealer',
      }),
    );
    const limiter = createOtpRateLimiter(config, {} as never);
    expect(limiter).toBeInstanceOf(PostgresOtpRateLimiter);
  });

  it('uses PostgreSQL for production postgres', () => {
    const config = loadConfig(
      env({
        NODE_ENV: 'production',
        API_BASE_URL: 'https://api.xdealer.uz',
        WEB_BASE_URL: 'https://xdealer.uz',
        CORS_ORIGINS: 'https://xdealer.uz',
        DATABASE_URL: 'postgresql://xdealer:prod-password@db.internal:5432/xdealer?schema=public',
        TRUSTED_PROXY_CIDRS: '10.0.0.2',
        OTP_SECRET: 'test-secret-abcdefghijklmnopqrstuvwxyz1234',
        OTP_RATE_LIMIT_BACKEND: 'postgres',
        OTP_RATE_LIMIT_HMAC_KEY: VALID_KEY,
        OTP_RATE_LIMIT_HMAC_KEY_VERSION: '1',
        OTP_DELIVERY_PROVIDER: 'devsms',
        DEVSMS_API_TOKEN: 'test-token',
        DEVSMS_SERVICE_NAME: 'XDealer',
      }),
    );
    const limiter = createOtpRateLimiter(config, {} as never);
    expect(limiter).toBeInstanceOf(PostgresOtpRateLimiter);
  });

  it('does not silently fall back to memory when PostgreSQL is selected without a key', () => {
    const config = loadConfig(
      env({
        OTP_RATE_LIMIT_BACKEND: 'postgres',
      }),
    );
    const tampered = {
      ...config,
      otpRateLimit: { ...config.otpRateLimit, hmacKey: undefined, hmacKeyVersion: undefined },
    } as unknown as AppConfig;
    expect(() => createOtpRateLimiter(tampered, {} as never)).toThrow();
  });
});
