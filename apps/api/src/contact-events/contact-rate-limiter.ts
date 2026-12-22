import { Inject, Injectable } from '@nestjs/common';

import { CLOCK, type Clock } from '../common/clock.js';
import { RateLimitedException } from '../common/rate-limit.exception.js';

const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 30;

/**
 * Single-instance in-memory limiter for contact initiation (ODR-R01, ODR-R04).
 *
 * The endpoint is authenticated, so the key is the resolved user id. It does
 * not depend on client IP, X-Forwarded-For or trusted-proxy readiness. General
 * per-IP protection belongs to the Nginx edge (ODR-R05); application per-IP
 * enforcement for contact initiation remains blocked by unresolved ODR-R06.
 * Distributed limiting is not implemented (ODR-R02).
 *
 * Expired user buckets are removed on each call, so state is bounded by the
 * users that made a request in the current rolling window.
 */
@Injectable()
export class ContactRateLimiter {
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
      if (newest === undefined || now - newest >= WINDOW_MS) {
        this.#buckets.delete(key);
      }
    }
  }

  consume(userId: string): void {
    const now = this.nowMs();
    this.pruneExpired(now);
    const key = `user:${userId}`;
    const current = (this.#buckets.get(key) ?? []).filter(
      (timestamp) => now - timestamp < WINDOW_MS,
    );

    if (current.length >= MAX_REQUESTS_PER_WINDOW) {
      this.#buckets.set(key, current);
      const oldest = current[0] ?? now;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + WINDOW_MS - now) / 1000),
      );
      throw new RateLimitedException(retryAfterSeconds);
    }

    current.push(now);
    this.#buckets.set(key, current);
  }
}
