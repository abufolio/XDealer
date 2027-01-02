import { createHmac } from 'node:crypto';

import type { Prisma } from '../generated/prisma/client.js';
import { Prisma as PrismaNamespace } from '../generated/prisma/client.js';
import type { AppConfig } from '../config/env.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { normalizePhone } from './phone-normalization.js';
import { RateLimitedException } from '../common/rate-limit.exception.js';

export const TELEGRAM_CHALLENGE_RATE_LIMITER = 'TELEGRAM_CHALLENGE_RATE_LIMITER';
export const TELEGRAM_CHALLENGE_PHONE_LIMIT = 5;
export const TELEGRAM_CHALLENGE_RATE_WINDOW_MS = 60_000;

export interface TelegramChallengeRateLimiter {
  consume(phone: string): Promise<void>;
}

/** Domain-separated HMAC-SHA256 identifier. Only lowercase hex leaves this module. */
export function hashTelegramChallengePhone(hmacKey: string, normalizedPhone: string): string {
  return createHmac('sha256', Buffer.from(hmacKey, 'base64url'))
    .update(`telegram-challenge:v1:phone:${normalizedPhone}`)
    .digest('hex');
}

function retrySecondsAfter(oldest: number, now: number, windowMs: number): number {
  return Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
}

export class InMemoryTelegramChallengeRateLimiter implements TelegramChallengeRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly clock: () => Date;

  constructor(clock: () => Date = () => new Date()) {
    this.clock = clock;
  }

  async consume(phone: string): Promise<void> {
    const normalized = normalizePhone(phone);
    if (normalized === null) {
      return;
    }
    const now = this.clock().getTime();
    if (!Number.isFinite(now)) {
      throw new RateLimitedException(1);
    }
    const cutoff = now - TELEGRAM_CHALLENGE_RATE_WINDOW_MS;
    const key = normalized;
    const current = (this.buckets.get(key) ?? []).filter((t) => t > cutoff);
    if (current.length >= TELEGRAM_CHALLENGE_PHONE_LIMIT) {
      this.buckets.set(key, current);
      const oldest = current[0] ?? now;
      throw new RateLimitedException(retrySecondsAfter(oldest, now, TELEGRAM_CHALLENGE_RATE_WINDOW_MS));
    }
    current.push(now);
    this.buckets.set(key, current);
  }
}

export class PostgresTelegramChallengeRateLimiter implements TelegramChallengeRateLimiter {
  private readonly hmacKey: string;
  private readonly keyVersion: number;

  constructor(
    private readonly prisma: PrismaService,
    hmacKey: string,
    keyVersion: number,
  ) {
    const decoded = Buffer.from(hmacKey, 'base64url');
    if (
      !/^[A-Za-z0-9_-]{43}$/.test(hmacKey) ||
      decoded.length !== 32 ||
      decoded.toString('base64url') !== hmacKey
    ) {
      throw new Error('Telegram challenge rate limit HMAC key is invalid.');
    }
    if (!Number.isInteger(keyVersion) || keyVersion < 1 || keyVersion > 32767) {
      throw new Error('Telegram challenge rate limit key version is invalid.');
    }
    this.hmacKey = hmacKey;
    this.keyVersion = keyVersion;
  }

  async consume(phone: string): Promise<void> {
    const normalized = normalizePhone(phone);
    if (normalized === null) {
      return;
    }
    const phoneHash = hashTelegramChallengePhone(this.hmacKey, normalized);

    try {
      await this.prisma.$transaction(
        async (tx) => this.checkInTransaction(tx, phoneHash),
        { isolationLevel: PrismaNamespace.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (error instanceof RateLimitedException) {
        throw error;
      }
      throw new RateLimitedException(1);
    }
  }

  private async checkInTransaction(tx: Prisma.TransactionClient, phoneHash: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('tg-challenge:phone'), hashtext(${phoneHash}))`;

    const clockRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp() AS now`;
    const now = clockRows[0]?.now;
    if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
      throw new RateLimitedException(1);
    }
    const cutoff = new Date(now.getTime() - TELEGRAM_CHALLENGE_RATE_WINDOW_MS);

    const mixedRows = await tx.$queryRaw<Array<{ mixed: boolean }>>`
      SELECT EXISTS (
        SELECT 1
        FROM otp_rate_limit_attempts
        WHERE attempted_at > ${cutoff}
          AND key_version <> ${this.keyVersion}
      ) AS mixed
    `;
    if (mixedRows[0]?.mixed === true) {
      throw new RateLimitedException(1);
    }

    const countRows = await tx.$queryRaw<Array<{ count: number }>>`
      SELECT COUNT(*)::int AS count
      FROM otp_rate_limit_attempts
      WHERE scope = 'telegram_challenge_phone'
        AND identifier_hash = ${phoneHash}
        AND key_version = ${this.keyVersion}
        AND attempted_at > ${cutoff}
    `;
    const count = Number(countRows[0]?.count ?? 0);

    if (count >= TELEGRAM_CHALLENGE_PHONE_LIMIT) {
      const retryRows = await tx.$queryRaw<Array<{ attempted_at: Date }>>`
        SELECT attempted_at
        FROM otp_rate_limit_attempts
        WHERE scope = 'telegram_challenge_phone'
          AND identifier_hash = ${phoneHash}
          AND key_version = ${this.keyVersion}
          AND attempted_at > ${cutoff}
        ORDER BY attempted_at ASC
        OFFSET ${Math.max(0, count - TELEGRAM_CHALLENGE_PHONE_LIMIT)}
        LIMIT 1
      `;
      const base = retryRows[0]?.attempted_at;
      const retryAfter = base instanceof Date && Number.isFinite(base.getTime())
        ? retrySecondsAfter(base.getTime(), now.getTime(), TELEGRAM_CHALLENGE_RATE_WINDOW_MS)
        : Math.ceil(TELEGRAM_CHALLENGE_RATE_WINDOW_MS / 1000);
      throw new RateLimitedException(retryAfter);
    }

    await tx.$executeRaw`
      INSERT INTO otp_rate_limit_attempts (scope, identifier_hash, key_version, attempted_at)
      VALUES ('telegram_challenge_phone', ${phoneHash}, ${this.keyVersion}, ${now})
    `;
  }
}

export function createTelegramChallengeRateLimiter(
  config: AppConfig,
  prisma: PrismaService,
): TelegramChallengeRateLimiter {
  const backend = config.otpRateLimit.backend ?? 'auto';
  const usePostgres = backend === 'postgres' || (backend === 'auto' && config.isProduction);
  if (backend === 'memory') {
    return new InMemoryTelegramChallengeRateLimiter();
  }
  if (usePostgres) {
    const hmacKey = config.otpRateLimit.hmacKey;
    const keyVersion = config.otpRateLimit.hmacKeyVersion;
    if (hmacKey === undefined || keyVersion === undefined) {
      throw new Error('Telegram challenge rate limiting is not configured.');
    }
    return new PostgresTelegramChallengeRateLimiter(prisma, hmacKey, keyVersion);
  }
  return new InMemoryTelegramChallengeRateLimiter();
}