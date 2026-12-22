import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { RateLimitedException } from '../common/rate-limit.exception.js';
import { ContactRateLimiter } from './contact-rate-limiter.js';

describe('ContactRateLimiter', () => {
  it('allows 30 requests per rolling minute per user and returns Retry-After on the 31st', () => {
    let now = 1_000_000;
    const limiter = new ContactRateLimiter(() => new Date(now));

    for (let index = 0; index < 30; index += 1) {
      limiter.consume('user-a');
    }

    now += 10_000;
    let caught: unknown;
    try {
      limiter.consume('user-a');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(RateLimitedException);
    expect((caught as RateLimitedException).getStatus()).toBe(429);
    expect((caught as RateLimitedException).getResponse()).toEqual({ code: 'RATE_LIMITED' });
    expect((caught as RateLimitedException).retryAfterSeconds).toBe(50);
  });

  it('resets after the sliding window and isolates users', () => {
    let now = 2_000_000;
    const limiter = new ContactRateLimiter(() => new Date(now));

    for (let index = 0; index < 30; index += 1) {
      limiter.consume('user-a');
    }
    expect(() => limiter.consume('user-b')).not.toThrow();

    now += 60_000;
    expect(() => limiter.consume('user-a')).not.toThrow();
  });

  it('removes expired user buckets so inactive users do not accumulate in memory', () => {
    let now = 3_000_000;
    const limiter = new ContactRateLimiter(() => new Date(now));

    for (let index = 0; index < 5; index += 1) {
      limiter.consume(`inactive-${index}`);
    }
    limiter.consume('active-user');
    expect(limiter.trackedKeyCount).toBe(6);

    now += 60_000;
    limiter.consume('new-user');
    expect(limiter.trackedKeyCount).toBe(1);

    now += 1_000;
    limiter.consume('new-user');
    expect(limiter.trackedKeyCount).toBe(1);
  });

  it('does not read forwarded headers or client IP for enforcement', () => {
    const stripComments = (value: string): string =>
      value.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').toLowerCase();
    const limiterSource = stripComments(
      readFileSync(new URL('./contact-rate-limiter.ts', import.meta.url), 'utf8'),
    );
    const controllerSource = stripComments(
      readFileSync(new URL('./contact-events.controller.ts', import.meta.url), 'utf8'),
    );
    for (const source of [limiterSource, controllerSource]) {
      expect(source).not.toContain('x-forwarded-for');
      expect(source).not.toContain('forwarded');
      expect(source).not.toContain('req.ip');
      expect(source).not.toContain('request.ip');
      expect(source).not.toMatch(/@req\s*\(/);
      expect(source).not.toMatch(/@ip\s*\(/);
    }
  });

  it('fails closed with an error on an invalid clock', () => {
    const limiter = new ContactRateLimiter(() => new Date('invalid'));
    expect(() => limiter.consume('user-a')).toThrow('Invalid clock value.');
  });
});
