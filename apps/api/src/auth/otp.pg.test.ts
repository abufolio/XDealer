import 'reflect-metadata';

import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { describe, beforeAll, afterAll, beforeEach, it, expect } from 'vitest';
import { vi } from 'vitest';

import { loadConfig } from '../config/env.js';
import type { AuditService } from '../audit/audit.service.js';
import { CredentialIssuanceService } from './credential-issuance.service.js';
import { OtpAuthService } from './otp.service.js';
import { OtpRepository } from './otp.repository.js';
import type { OtpRateLimiter } from './otp-rate-limiter.js';
import { FakeOtpDeliveryProvider } from './otp-delivery.js';
import { AccessTokenSigner } from './access-token.signer.js';
import { createAccessTokenKeyring } from './access-token-keyring.js';
import { systemClock } from '../common/clock.js';

const DATABASE_URL = process.env.DATABASE_URL ?? '';
if (DATABASE_URL.length === 0) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

function makeClient(): PrismaClient {
  const pool = new Pool({ connectionString: DATABASE_URL, max: 4 });
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

const PHONE = '+998901234567';

describe('OTP authentication PostgreSQL integration', () => {
  let prisma: PrismaClient;
  let service: OtpAuthService;
  let repository: OtpRepository;
  let delivery: FakeOtpDeliveryProvider;

  beforeAll(async () => {
    loadConfig({
      ...process.env,
      NODE_ENV: 'development',
      PORT: '4000',
      API_BASE_URL: 'http://localhost:4000',
      WEB_BASE_URL: 'http://localhost:3000',
      CORS_ORIGINS: 'http://localhost:3000',
      DATABASE_URL: DATABASE_URL,
      OTP_SECRET: 'test-secret-abcdefghijklmnopqrstuvwxyz1234',
      OTP_KEY_VERSION: '1',
    } as Record<string, string>);
    prisma = makeClient();
    repository = new OtpRepository(prisma as never);
    delivery = new FakeOtpDeliveryProvider();
    const audit = { record: vi.fn().mockResolvedValue({}) } as unknown as AuditService;
    const { generateKeyPairSync } = await import('node:crypto');
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
    const publicPem = publicKey.export({ type: 'spki', format: 'pem' }) as string;
    const keyring = await createAccessTokenKeyring({
      issuer: 'iss',
      audience: 'aud',
      clientId: 'client',
      activeKid: 'k1',
      privateKeyPem: privatePem,
      publicKeys: [{ kid: 'k1', publicKeyPem: publicPem }],
    });
    const credentials = new CredentialIssuanceService(
      new (await import('./refresh-token.repository.js')).RefreshTokenRepository(prisma as never),
      new AccessTokenSigner(keyring, systemClock),
      keyring,
      systemClock,
    );
    const rateLimiter = {
      checkAndRecord: vi.fn().mockResolvedValue({ accepted: true }),
    } as unknown as OtpRateLimiter;
    service = new OtpAuthService(
      repository,
      credentials,
      audit,
      systemClock,
      delivery,
      rateLimiter,
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    delivery.sent.length = 0;
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "verification_grants", "otp_codes", "otp_rate_limit_attempts", "refresh_tokens", "user_sessions", "users" CASCADE',
    );
  });

  it('issues and verifies an OTP, then rejects replay', async () => {
    const request = await service.requestOtp({ phone: PHONE, ip: '127.0.0.1' });
    expect(request.expiresIn).toBe(300);
    expect(delivery.sent).toHaveLength(1);
    const code = delivery.sent[0]!.code;

    const verified = await service.verifyOtp({ phone: PHONE, code, ip: '127.0.0.1' });
    expect(verified.grant).toBeTruthy();

    await expect(service.verifyOtp({ phone: PHONE, code, ip: '127.0.0.1' })).rejects.toBeTruthy();
  });

  it('rejects an invalid OTP and counts attempts', async () => {
    await service.requestOtp({ phone: PHONE, ip: '127.0.0.1' });
    await expect(service.verifyOtp({ phone: PHONE, code: '000000', ip: '127.0.0.1' })).rejects.toBeTruthy();
    const row = await prisma.otpCode.findFirst({ where: { phone: PHONE } });
    expect(row?.attemptCount).toBe(1);
  });

  it('allows at most one concurrent verification', async () => {
    await service.requestOtp({ phone: PHONE, ip: '127.0.0.1' });
    const code = delivery.sent[0]!.code;
    const results = await Promise.allSettled([
      service.verifyOtp({ phone: PHONE, code, ip: '127.0.0.1' }),
      service.verifyOtp({ phone: PHONE, code, ip: '127.0.0.1' }),
    ]);
    const successes = results.filter((r) => r.status === 'fulfilled');
    expect(successes).toHaveLength(1);
  });

  it('rejects an expired OTP', async () => {
    await service.requestOtp({ phone: PHONE, ip: '127.0.0.1' });
    await prisma.otpCode.updateMany({ where: { phone: PHONE }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const code = delivery.sent[0]!.code;
    await expect(service.verifyOtp({ phone: PHONE, code, ip: '127.0.0.1' })).rejects.toBeTruthy();
  });

  it('allows at most one concurrent grant completion', async () => {
    const concurrentPhone = '+998901234569';
    await service.requestOtp({ phone: concurrentPhone, ip: '127.0.0.1' });
    const code = delivery.sent[delivery.sent.length - 1]!.code;
    const verified = await service.verifyOtp({ phone: concurrentPhone, code, ip: '127.0.0.1' });
    const results = await Promise.allSettled([
      service.complete({ grant: verified.grant, fullName: 'Test User', ip: '127.0.0.1' }),
      service.complete({ grant: verified.grant, fullName: 'Test User', ip: '127.0.0.1' }),
    ]);
    const successes = results.filter((r) => r.status === 'fulfilled');
    expect(successes).toHaveLength(1);
  });

  it('rejects blocked users during completion', async () => {
    const blockedPhone = '+998901234568';
    await prisma.user.create({
      data: {
        id: globalThis.crypto.randomUUID(),
        phone: blockedPhone,
        fullName: 'Blocked User',
        status: 'blocked',
        deletedAt: null,
      },
    });
    delivery.sent.length = 0;
    await service.requestOtp({ phone: blockedPhone, ip: '127.0.0.1' });
    const code = delivery.sent[0]!.code;
    const verified = await service.verifyOtp({ phone: blockedPhone, code, ip: '127.0.0.1' });
    await expect(service.complete({ grant: verified.grant, fullName: 'Test User', ip: '127.0.0.1' })).rejects.toBeTruthy();
  });

  it('rolls back grant consumption when completion input is invalid', async () => {
    const rollbackPhone = '+998901234570';
    await service.requestOtp({ phone: rollbackPhone, ip: '127.0.0.1' });
    const code = delivery.sent[delivery.sent.length - 1]!.code;
    const verified = await service.verifyOtp({ phone: rollbackPhone, code, ip: '127.0.0.1' });
    await expect(service.complete({ grant: verified.grant, fullName: '', ip: '127.0.0.1' })).rejects.toBeTruthy();
    const completed = await service.complete({ grant: verified.grant, fullName: 'Retry User', ip: '127.0.0.1' });
    expect(completed.accessToken).toBeTruthy();
  });

  it('rejects an OTP whose key version is not configured', async () => {
    const keyVersionPhone = '+998901234571';
    await service.requestOtp({ phone: keyVersionPhone, ip: '127.0.0.1' });
    await prisma.otpCode.updateMany({ where: { phone: keyVersionPhone }, data: { keyVersion: 999 } });
    const code = delivery.sent[delivery.sent.length - 1]!.code;
    await expect(service.verifyOtp({ phone: keyVersionPhone, code, ip: '127.0.0.1' })).rejects.toBeTruthy();
  });

  it('rejects grant replay', async () => {
    const replayPhone = '+998901234572';
    await service.requestOtp({ phone: replayPhone, ip: '127.0.0.1' });
    const code = delivery.sent[delivery.sent.length - 1]!.code;
    const verified = await service.verifyOtp({ phone: replayPhone, code, ip: '127.0.0.1' });
    const completed = await service.complete({ grant: verified.grant, fullName: 'Test User', ip: '127.0.0.1' });
    expect(completed.accessToken).toBeTruthy();
    await expect(service.complete({ grant: verified.grant, fullName: 'Test User', ip: '127.0.0.1' })).rejects.toBeTruthy();
  });

  it('serializes concurrent OTP requests and enforces cooldown', async () => {
    const concurrentRequestPhone = '+998901234573';
    const results = await Promise.allSettled([
      service.requestOtp({ phone: concurrentRequestPhone, ip: '127.0.0.1' }),
      service.requestOtp({ phone: concurrentRequestPhone, ip: '127.0.0.1' }),
    ]);
    const successes = results.filter((result) => result.status === 'fulfilled');
    const failures = results.filter((result) => result.status === 'rejected');
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    expect((failures[0] as PromiseRejectedResult).reason?.status).toBe(429);
  });

  it('verifies an OTP created with an old configured key after the current key changes', async () => {
    const oldKeyPhone = '+998901234574';
    const oldSecret = 'test-secret-abcdefghijklmnopqrstuvwxyz1234';
    const newSecret = 'new-secret-abcdefghijklmnopqrstuvwxyz1234';
    await service.requestOtp({ phone: oldKeyPhone, ip: '127.0.0.1' });
    const code = delivery.sent[delivery.sent.length - 1]!.code;

    loadConfig({
      ...process.env,
      NODE_ENV: 'development',
      PORT: '4000',
      API_BASE_URL: 'http://localhost:4000',
      WEB_BASE_URL: 'http://localhost:3000',
      CORS_ORIGINS: 'http://localhost:3000',
      DATABASE_URL,
      OTP_SECRET: newSecret,
      OTP_KEY_VERSION: '2',
      OTP_SECRETS: JSON.stringify({ 1: oldSecret, 2: newSecret }),
    } as Record<string, string>);

    try {
      const verified = await service.verifyOtp({ phone: oldKeyPhone, code, ip: '127.0.0.1' });
      expect(verified.grant).toBeTruthy();
    } finally {
      loadConfig({
        ...process.env,
        NODE_ENV: 'development',
        PORT: '4000',
        API_BASE_URL: 'http://localhost:4000',
        WEB_BASE_URL: 'http://localhost:3000',
        CORS_ORIGINS: 'http://localhost:3000',
        DATABASE_URL,
        OTP_SECRET: oldSecret,
        OTP_KEY_VERSION: '1',
      } as Record<string, string>);
    }
  });

  it('respects the cleanup retention boundary', async () => {
    const cleanupPhone = '+998901234575';
    const now = new Date();
    await prisma.otpCode.createMany({
      data: [
        {
          id: globalThis.crypto.randomUUID(),
          phone: cleanupPhone,
          purpose: 'login',
          codeHash: 'a'.repeat(64),
          keyVersion: 1,
          expiresAt: new Date(now.getTime() - 1000),
          maxAttempts: 5,
          createdAt: new Date(now.getTime() - 1000),
        },
        {
          id: globalThis.crypto.randomUUID(),
          phone: cleanupPhone,
          purpose: 'login',
          codeHash: 'b'.repeat(64),
          keyVersion: 1,
          expiresAt: new Date(now.getTime() + 60_000),
          maxAttempts: 5,
          createdAt: now,
        },
      ],
    });
    const cleanup = new (await import('./otp-cleanup.service.js')).OtpCleanupService(
      repository,
      systemClock,
    );
    const report = await cleanup.cleanup({ retentionDays: 0, batchSize: 100, maxBatches: 10 });
    expect(report.deletedOtpCodes).toBeGreaterThanOrEqual(1);
    const remaining = await prisma.otpCode.count({ where: { phone: cleanupPhone } });
    expect(remaining).toBe(1);
  });

  it('respects cleanup batch size and maximum batch count', async () => {
    const batchPhone = '+998901234576';
    const rows = Array.from({ length: 25 }, (_, index) => ({
      id: globalThis.crypto.randomUUID(),
      phone: batchPhone,
      purpose: 'login' as const,
      codeHash: 'c'.repeat(64),
      keyVersion: 1,
      expiresAt: new Date(Date.now() - 60_000 - index),
      maxAttempts: 5,
    }));
    await prisma.otpCode.createMany({ data: rows });
    const cleanup = new (await import('./otp-cleanup.service.js')).OtpCleanupService(
      repository,
      systemClock,
    );
    const report = await cleanup.cleanup({ retentionDays: 0, batchSize: 5, maxBatches: 2 });
    expect(report.deletedOtpCodes).toBe(10);
    expect(report.batches).toBe(2);
    const remaining = await prisma.otpCode.count({ where: { phone: batchPhone } });
    expect(remaining).toBe(15);
  });

  it('makes repeated cleanup safe', async () => {
    const repeatedPhone = '+998901234577';
    const rows = Array.from({ length: 3 }, (_, index) => ({
      id: globalThis.crypto.randomUUID(),
      phone: repeatedPhone,
      purpose: 'login' as const,
      codeHash: 'd'.repeat(64),
      keyVersion: 1,
      expiresAt: new Date(Date.now() - 60_000 - index),
      maxAttempts: 5,
    }));
    await prisma.otpCode.createMany({ data: rows });
    const cleanup = new (await import('./otp-cleanup.service.js')).OtpCleanupService(
      repository,
      systemClock,
    );
    const first = await cleanup.cleanup({ retentionDays: 0, batchSize: 10, maxBatches: 10 });
    const second = await cleanup.cleanup({ retentionDays: 0, batchSize: 10, maxBatches: 10 });
    expect(first.deletedOtpCodes).toBe(3);
    expect(second.deletedOtpCodes).toBe(0);
  });
});
