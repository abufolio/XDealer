import { describe, it, expect, vi, beforeAll } from 'vitest';
import type { Prisma } from '../generated/prisma/client.js';
import type { AuditService } from '../audit/audit.service.js';
import { loadConfig } from '../config/env.js';
import type { CredentialIssuanceService } from './credential-issuance.service.js';
import type { OtpRepository } from './otp.repository.js';
import { OtpAuthService } from './otp.service.js';
import { FakeOtpDeliveryProvider } from './otp-delivery.js';
import { InMemoryOtpRateLimiter } from './otp-rate-limiter.js';

describe('OTP audit privacy', () => {
  beforeAll(() => {
    loadConfig({
      NODE_ENV: 'development',
      PORT: '4000',
      API_BASE_URL: 'http://localhost:4000',
      WEB_BASE_URL: 'http://localhost:3000',
      CORS_ORIGINS: 'http://localhost:3000',
      DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
      OTP_SECRET: 'test-secret-abcdefghijklmnopqrstuvwxyz1234',
      OTP_KEY_VERSION: '1',
    } as Record<string, string>);
  });

  it('does not include the phone number in audit payloads', async () => {
    const tx = { $executeRaw: vi.fn().mockResolvedValue(0) } as unknown as Prisma.TransactionClient;
    const repository = {
      transaction: async <T>(
        operation: (client: Prisma.TransactionClient) => Promise<T>,
      ): Promise<T> => operation(tx),
      findLatestOtp: vi.fn().mockResolvedValue(null),
      supersedePreviousOtps: vi.fn().mockResolvedValue(undefined),
      createOtp: vi.fn().mockResolvedValue(undefined),
      findLatestActiveOtp: vi.fn(),
      incrementOtpAttempt: vi.fn(),
      consumeOtp: vi.fn(),
      createGrant: vi.fn(),
      findGrantByHash: vi.fn(),
      consumeGrant: vi.fn(),
      findUserByPhone: vi.fn(),
    } as unknown as OtpRepository;
    const audit = { record: vi.fn().mockResolvedValue({}) };
    const delivery = new FakeOtpDeliveryProvider();
    const service = new OtpAuthService(
      repository,
      {} as unknown as CredentialIssuanceService,
      audit as unknown as AuditService,
      () => new Date(),
      delivery,
      new InMemoryOtpRateLimiter(() => new Date()),
    );
    await service.requestOtp({ phone: '+998901234567', ip: '127.0.0.1' });
    const auditInput = audit.record.mock.calls[0]?.[1];
    expect(auditInput?.after).not.toHaveProperty('phone');
    expect(auditInput?.after).toHaveProperty('phoneHash');
  });
});
