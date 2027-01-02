import { Inject, Injectable } from '@nestjs/common';

import { CLOCK, type Clock } from '../common/clock.js';
import { RateLimitedException } from '../common/rate-limit.exception.js';
import type { AppConfig } from '../config/env.js';

export const ADMIN_RATE_LIMITER = 'ADMIN_RATE_LIMITER';
/** ODR-ADMIN-08: 300 requests per minute per authenticated administrative user. */
export const ADMIN_RATE_LIMIT_MAX_REQUESTS = 300;
export const ADMIN_RATE_LIMIT_WINDOW_MS = 60_000;

const SAFE_USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface AdminRateLimiter {
  consume(userId: string): void;
}

/**
 * Development and unit-test limiter for ODR-ADMIN-08.
 *
 * The key is the server-authenticated canonical user id. Client-supplied
 * headers, body fields and IP addresses are never read. A rolling one-minute
 * window is used, matching the existing application rate-limit semantics
 * (ODR-R04). Expired buckets are removed on each call, so memory stays bounded
 * by the users that made a request in the current window. No background timers
 * are used. Raw identifiers are not logged.
 */
@Injectable()
export class InMemoryAdminRateLimiter implements AdminRateLimiter {
  readonly #buckets = new Map<string, number[]>();
  readonly #clock: Clock;

  constructor(@Inject(CLOCK) clock: Clock) {
    this.#clock = clock;
  }

  /** Diagnostic view of in-memory state size; not used for enforcement. */
  get trackedKeyCount(): number {
    return this.#buckets.size;
  }

  private nowMs(): number {
    const value = this.#clock();
    if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
      throw new Error('Invalid clock value.');
    }
    return value.getTime();
  }

  private pruneExpired(now: number): void {
    for (const [key, timestamps] of this.#buckets) {
      const newest = timestamps[timestamps.length - 1];
      if (newest === undefined || now - newest >= ADMIN_RATE_LIMIT_WINDOW_MS) {
        this.#buckets.delete(key);
      }
    }
  }

  consume(userId: string): void {
    if (typeof userId !== 'string' || !SAFE_USER_ID.test(userId)) {
      // Invalid identity fails closed and never shares a bucket.
      throw new RateLimitedException(1);
    }
    const now = this.nowMs();
    this.pruneExpired(now);
    const current = (this.#buckets.get(userId) ?? []).filter(
      (timestamp) => now - timestamp < ADMIN_RATE_LIMIT_WINDOW_MS,
    );

    if (current.length >= ADMIN_RATE_LIMIT_MAX_REQUESTS) {
      this.#buckets.set(userId, current);
      const oldest = current[0] ?? now;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + ADMIN_RATE_LIMIT_WINDOW_MS - now) / 1000),
      );
      throw new RateLimitedException(retryAfterSeconds);
    }

    current.push(now);
    this.#buckets.set(userId, current);
  }
}

/**
 * Production placeholder. Shared multi-instance enforcement is mandatory for
 * ODR-ADMIN-08, but no shared storage is currently approved (Redis rejected,
 * no new table or migration). Until the production storage prerequisite is
 * approved and implemented, administrative endpoints fail closed with HTTP 429
 * instead of silently using a per-process in-memory limiter. Unrelated
 * production routes are not affected.
 */
export class UnavailableAdminRateLimiter implements AdminRateLimiter {
  consume(_userId: string): void {
    throw new RateLimitedException(1);
  }
}

export function createAdminRateLimiter(
  config: AppConfig,
  clock: Clock,
): AdminRateLimiter {
  if (config.isProduction) {
    return new UnavailableAdminRateLimiter();
  }
  return new InMemoryAdminRateLimiter(clock);
}
