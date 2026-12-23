import { describe, it, expect, vi, beforeAll } from 'vitest';

import { loadConfig } from '../config/env.js';
import { OtpAuthService } from './otp.service.js';
import { RateLimitedException } from '../common/rate-limit.exception.js';

describe('OTP delivery outcomes', () => {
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

  function makeService(delivery: { send: ReturnType<typeof vi.fn> }) {
    const deleteMock = vi.fn().mockResolvedValue({});
    const tx = { $executeRaw: vi.fn().mockResolvedValue(0), otpCode: { delete: deleteMock } } as any;
    const repository = {
      transaction: (operation: (tx: any) => Promise<any>) => operation(tx),
      findLatestOtp: vi.fn().mockResolvedValue(null),
      supersedePreviousOtps: vi.fn().mockResolvedValue(undefined),
      createOtp: vi.fn().mockResolvedValue(undefined),
      otpCode: { delete: deleteMock },
    } as any;
    const audit = { record: vi.fn().mockResolvedValue({}) } as any;
    const rateLimiter = { checkAndRecord: vi.fn().mockResolvedValue({ accepted: true }) } as any;
    const service = new OtpAuthService(repository, {} as any, audit, () => new Date(), delivery as any, rateLimiter);
    return { service, repository };
  }

  it('removes the OTP after a definite rejection', async () => {
    const delivery = { send: vi.fn().mockResolvedValue({ outcome: 'rejected', reason: 'blocked' }) };
    const { service, repository } = makeService(delivery);
    await expect(service.requestOtp({ phone: '+998901234567', ip: '127.0.0.1' })).rejects.toMatchObject({
      response: { code: 'OTP_DELIVERY_REJECTED' },
    });
    expect(repository.otpCode.delete).toHaveBeenCalled();
  });

  it('preserves the OTP after an unknown outcome', async () => {
    const delivery = { send: vi.fn().mockResolvedValue({ outcome: 'unknown', reason: 'timeout' }) };
    const { service, repository } = makeService(delivery);
    await expect(service.requestOtp({ phone: '+998901234567', ip: '127.0.0.1' })).rejects.toMatchObject({
      response: { code: 'OTP_DELIVERY_OUTCOME_UNKNOWN' },
    });
    expect(repository.otpCode.delete).not.toHaveBeenCalled();
  });

  it('completes normally after an accepted delivery', async () => {
    const delivery = { send: vi.fn().mockResolvedValue({ outcome: 'accepted' }) };
    const { service } = makeService(delivery);
    const result = await service.requestOtp({ phone: '+998901234567', ip: '127.0.0.1' });
    expect(result.expiresIn).toBe(300);
  });
});
