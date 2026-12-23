import { createHmac } from 'node:crypto';

import type { Prisma } from '../generated/prisma/client.js';
import { Prisma as PrismaNamespace } from '../generated/prisma/client.js';
import { canonicalizeClientIp } from '../common/trusted-proxy.js';
import type { AppConfig } from '../config/env.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { normalizePhone } from './phone-normalization.js';

export const OTP_RATE_LIMITER = 'OTP_RATE_LIMITER';
export const OTP_PHONE_LIMIT = 5;
export const OTP_IP_LIMIT = 20;
export const OTP_RATE_LIMIT_WINDOW_MS = 60_000;
export const OTP_RATE_LIMIT_RETENTION_MINUTES = 5;

export type OtpRateLimitScope = 'phone' | 'ip';

export type OtpRateLimitResult =
  | { readonly accepted: true }
  | {
      readonly accepted: false;
      readonly reason: 'phone_limit' | 'ip_limit';
      readonly retryAfterSeconds: number;
    }
  | { readonly accepted: false; readonly reason: 'backend_unavailable' | 'invalid_identity' };

export interface OtpRateLimiter {
  checkAndRecord(input: { readonly phone: string; readonly ip?: string }): Promise<OtpRateLimitResult>;
}

/** Domain-separated HMAC-SHA256 identifiers. Only lowercase hex leaves this module. */
export function hashOtpRateLimitPhone(hmacKey: string, normalizedPhone: string): string {
  return createHmac('sha256', Buffer.from(hmacKey, 'base64url'))
    .update(`otp-rate:v1:phone:${normalizedPhone}`)
    .digest('hex');
}

export function hashOtpRateLimitIp(hmacKey: string, canonicalIp: string): string {
  return createHmac('sha256', Buffer.from(hmacKey, 'base64url'))
    .update(`otp-rate:v1:ip:${canonicalIp}`)
    .digest('hex');
}

function retrySecondsAfter(oldest: number, now: number, windowMs: number): number {
  return Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
}

/**
 * Development and unit-test only limiter. AuthModule selects this only when
 * the validated environment is not production.
 */
export class InMemoryOtpRateLimiter implements OtpRateLimiter {
  private readonly phoneBuckets = new Map<string, number[]>();
  private readonly ipBuckets = new Map<string, number[]>();

  constructor(private readonly clock: () => Date = () => new Date()) {}

  async checkAndRecord(input: { readonly phone: string; readonly ip?: string }): Promise<OtpRateLimitResult> {
    const phone = normalizePhone(input.phone);
    if (phone === null) {
      return { accepted: false, reason: 'invalid_identity' };
    }
    let ip: string | null = null;
    if (input.ip !== undefined) {
      ip = canonicalizeClientIp(input.ip);
      if (ip === null) {
        return { accepted: false, reason: 'invalid_identity' };
      }
    }
    const clock = this.clock();
    if (!(clock instanceof Date) || !Number.isFinite(clock.getTime())) {
      return { accepted: false, reason: 'backend_unavailable' };
    }
    const now = clock.getTime();
    const cutoff = now - OTP_RATE_LIMIT_WINDOW_MS;
    const phoneBucket = (this.phoneBuckets.get(phone) ?? []).filter((time) => time > cutoff);
    const ipBucket = ip === null ? [] : (this.ipBuckets.get(ip) ?? []).filter((time) => time > cutoff);

    const phoneExceeded = phoneBucket.length >= OTP_PHONE_LIMIT;
    const ipExceeded = ip !== null && ipBucket.length >= OTP_IP_LIMIT;
    if (phoneExceeded || ipExceeded) {
      let retryAfterSeconds = 1;
      if (phoneExceeded) {
        const offset = Math.max(0, phoneBucket.length - OTP_PHONE_LIMIT);
        retryAfterSeconds = Math.max(
          retryAfterSeconds,
          retrySecondsAfter(phoneBucket[offset]!, now, OTP_RATE_LIMIT_WINDOW_MS),
        );
      }
      if (ipExceeded) {
        const offset = Math.max(0, ipBucket.length - OTP_IP_LIMIT);
        retryAfterSeconds = Math.max(
          retryAfterSeconds,
          retrySecondsAfter(ipBucket[offset]!, now, OTP_RATE_LIMIT_WINDOW_MS),
        );
      }
      return {
        accepted: false,
        reason: phoneExceeded ? 'phone_limit' : 'ip_limit',
        retryAfterSeconds,
      };
    }

    if (phoneBucket.length >= OTP_PHONE_LIMIT || ipBucket.length >= OTP_IP_LIMIT) {
      return { accepted: false, reason: 'backend_unavailable' };
    }
    phoneBucket.push(now);
    this.phoneBuckets.set(phone, phoneBucket);
    if (ip !== null) {
      ipBucket.push(now);
      this.ipBuckets.set(ip, ipBucket);
    }
    return { accepted: true };
  }
}

/**
 * Durable PostgreSQL limiter. Both limits and both attempt rows are committed
 * in one READ COMMITTED transaction before OTP creation and delivery begin.
 * Any database error maps to backend_unavailable; there is no memory fallback.
 */
export class PostgresOtpRateLimiter implements OtpRateLimiter {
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
      throw new Error('OTP rate limit HMAC key is invalid.');
    }
    if (!Number.isInteger(keyVersion) || keyVersion < 1 || keyVersion > 32767) {
      throw new Error('OTP rate limit key version is invalid.');
    }
    this.hmacKey = hmacKey;
    this.keyVersion = keyVersion;
  }

  async checkAndRecord(input: { readonly phone: string; readonly ip?: string }): Promise<OtpRateLimitResult> {
    const phone = normalizePhone(input.phone);
    const canonicalIp = canonicalizeClientIp(input.ip);
    if (phone === null || canonicalIp === null) {
      return { accepted: false, reason: 'invalid_identity' };
    }
    const phoneHash = hashOtpRateLimitPhone(this.hmacKey, phone);
    const ipHash = hashOtpRateLimitIp(this.hmacKey, canonicalIp);

    try {
      return await this.prisma.$transaction<OtpRateLimitResult>(
        async (tx) => this.checkInTransaction(tx, phoneHash, ipHash),
        { isolationLevel: PrismaNamespace.TransactionIsolationLevel.ReadCommitted },
      );
    } catch {
      return { accepted: false, reason: 'backend_unavailable' };
    }
  }

  private async checkInTransaction(
    tx: Prisma.TransactionClient,
    phoneHash: string,
    ipHash: string,
  ): Promise<OtpRateLimitResult> {
    // Global advisory-lock order is IP, then phone. Scope-specific namespaces
    // are stable across API processes and PostgreSQL sessions.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('otp-rate:ip'), hashtext(${ipHash}))`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('otp-rate:phone'), hashtext(${phoneHash}))`;

    const clockRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp() AS now`;
    const now = clockRows[0]?.now;
    if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
      return { accepted: false, reason: 'backend_unavailable' };
    }
    const cutoff = new Date(now.getTime() - OTP_RATE_LIMIT_WINDOW_MS);

    // Online key rotation is not supported. An active row from another key
    // version means mixed writers; fail closed instead of bypassing limits.
    const mixedRows = await tx.$queryRaw<Array<{ mixed: boolean }>>`
      SELECT EXISTS (
        SELECT 1
        FROM otp_rate_limit_attempts
        WHERE attempted_at > ${cutoff}
          AND key_version <> ${this.keyVersion}
      ) AS mixed
    `;
    if (mixedRows[0]?.mixed === true) {
      return { accepted: false, reason: 'backend_unavailable' };
    }

    const phoneRows = await tx.$queryRaw<Array<{ count: number }>>`
      SELECT COUNT(*)::int AS count
      FROM otp_rate_limit_attempts
      WHERE scope = 'phone'
        AND identifier_hash = ${phoneHash}
        AND key_version = ${this.keyVersion}
        AND attempted_at > ${cutoff}
    `;
    const ipRows = await tx.$queryRaw<Array<{ count: number }>>`
      SELECT COUNT(*)::int AS count
      FROM otp_rate_limit_attempts
      WHERE scope = 'ip'
        AND identifier_hash = ${ipHash}
        AND key_version = ${this.keyVersion}
        AND attempted_at > ${cutoff}
    `;
    const phoneCount = Number(phoneRows[0]?.count ?? 0);
    const ipCount = Number(ipRows[0]?.count ?? 0);

    const phoneExceeded = phoneCount >= OTP_PHONE_LIMIT;
    const ipExceeded = ipCount >= OTP_IP_LIMIT;
    if (phoneExceeded || ipExceeded) {
      let retryAfterSeconds = 1;
      if (phoneExceeded) {
        retryAfterSeconds = Math.max(
          retryAfterSeconds,
          await this.retryAfterFor(
            tx,
            'phone',
            phoneHash,
            phoneCount,
            OTP_PHONE_LIMIT,
            cutoff,
            now,
          ),
        );
      }
      if (ipExceeded) {
        retryAfterSeconds = Math.max(
          retryAfterSeconds,
          await this.retryAfterFor(tx, 'ip', ipHash, ipCount, OTP_IP_LIMIT, cutoff, now),
        );
      }
      return {
        accepted: false,
        reason: phoneExceeded ? 'phone_limit' : 'ip_limit',
        retryAfterSeconds,
      };
    }

    await tx.$executeRaw`
      INSERT INTO otp_rate_limit_attempts (scope, identifier_hash, key_version, attempted_at)
      VALUES
        ('phone', ${phoneHash}, ${this.keyVersion}, ${now}),
        ('ip', ${ipHash}, ${this.keyVersion}, ${now})
    `;
    return { accepted: true };
  }

  private async retryAfterFor(
    tx: Prisma.TransactionClient,
    scope: OtpRateLimitScope,
    identifierHash: string,
    count: number,
    limit: number,
    cutoff: Date,
    now: Date,
  ): Promise<number> {
    const offset = Math.max(0, count - limit);
    const rows = await tx.$queryRaw<Array<{ attempted_at: Date }>>`
      SELECT attempted_at
      FROM otp_rate_limit_attempts
      WHERE scope = ${scope}
        AND identifier_hash = ${identifierHash}
        AND key_version = ${this.keyVersion}
        AND attempted_at > ${cutoff}
      ORDER BY attempted_at ASC
      OFFSET ${offset}
      LIMIT 1
    `;
    const expirationBase = rows[0]?.attempted_at;
    if (!(expirationBase instanceof Date) || !Number.isFinite(expirationBase.getTime())) {
      return Math.ceil(OTP_RATE_LIMIT_WINDOW_MS / 1000);
    }
    return retrySecondsAfter(expirationBase.getTime(), now.getTime(), OTP_RATE_LIMIT_WINDOW_MS);
  }
}

export function createOtpRateLimiter(
  config: AppConfig,
  prisma: PrismaService,
): OtpRateLimiter {
  const backend = config.otpRateLimit.backend ?? 'auto';
  const usePostgres =
    backend === 'postgres' || (backend === 'auto' && config.isProduction);
  if (backend === 'memory') {
    return new InMemoryOtpRateLimiter();
  }
  if (usePostgres) {
    const hmacKey = config.otpRateLimit.hmacKey;
    const keyVersion = config.otpRateLimit.hmacKeyVersion;
    if (hmacKey === undefined || keyVersion === undefined) {
      throw new Error('PostgreSQL OTP rate limiting is not configured.');
    }
    return new PostgresOtpRateLimiter(prisma, hmacKey, keyVersion);
  }
  return new InMemoryOtpRateLimiter();
}
