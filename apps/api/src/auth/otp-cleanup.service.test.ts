import { describe, expect, it, vi } from 'vitest';

import { OtpCleanupService } from './otp-cleanup.service.js';
import type { OtpRepository } from './otp.repository.js';

describe('OtpCleanupService', () => {
  it('respects batch size and maximum batch count', async () => {
    const cleanupExpired = vi.fn().mockResolvedValue({ otpCodes: 5, verificationGrants: 5, rateLimitAttempts: 5 });
    const repository = {
      transaction: async (operation: (tx: unknown) => Promise<unknown>) => operation({}),
      cleanupExpired,
    } as unknown as OtpRepository;
    const service = new OtpCleanupService(repository, () => new Date('2026-12-21T00:00:00.000Z'));

    const result = await service.cleanup({ batchSize: 5, retentionDays: 7, maxBatches: 2 });

    expect(cleanupExpired).toHaveBeenCalledTimes(2);
    expect(result.batches).toBe(2);
    expect(result.deletedOtpCodes).toBe(10);
    expect(result.deletedVerificationGrants).toBe(10);
  });

  it('stops early when a batch is smaller than the batch size', async () => {
    const cleanupExpired = vi
      .fn()
      .mockResolvedValueOnce({ otpCodes: 5, verificationGrants: 5, rateLimitAttempts: 5 })
      .mockResolvedValueOnce({ otpCodes: 2, verificationGrants: 1, rateLimitAttempts: 1 });
    const repository = {
      transaction: async (operation: (tx: unknown) => Promise<unknown>) => operation({}),
      cleanupExpired,
    } as unknown as OtpRepository;
    const service = new OtpCleanupService(repository, () => new Date('2026-12-21T00:00:00.000Z'));

    const result = await service.cleanup({ batchSize: 5, retentionDays: 7, maxBatches: 10 });

    expect(cleanupExpired).toHaveBeenCalledTimes(2);
    expect(result.batches).toBe(2);
    expect(result.deletedOtpCodes).toBe(7);
  });

  it('computes the retention cutoff', async () => {
    const cleanupExpired = vi.fn().mockResolvedValue({ otpCodes: 0, verificationGrants: 0, rateLimitAttempts: 0 });
    const repository = {
      transaction: async (operation: (tx: unknown) => Promise<unknown>) => operation({}),
      cleanupExpired,
    } as unknown as OtpRepository;
    const now = new Date('2026-12-21T00:00:00.000Z');
    const service = new OtpCleanupService(repository, () => now);

    await service.cleanup({ retentionDays: 7, batchSize: 10, maxBatches: 1 });

    const cutoff = cleanupExpired.mock.calls[0]![1] as Date;
    expect(cutoff.toISOString()).toBe('2026-12-14T00:00:00.000Z');
  });

  it('rejects invalid cleanup options', async () => {
    const repository = {
      transaction: async (operation: (tx: unknown) => Promise<unknown>) => operation({}),
      cleanupExpired: vi.fn(),
    } as unknown as OtpRepository;
    const service = new OtpCleanupService(repository, () => new Date());

    await expect(service.cleanup({ batchSize: 0 })).rejects.toThrow();
    await expect(service.cleanup({ batchSize: 1.5 })).rejects.toThrow();
    await expect(service.cleanup({ batchSize: Number.NaN })).rejects.toThrow();
    await expect(service.cleanup({ maxBatches: 0 })).rejects.toThrow();
    await expect(service.cleanup({ retentionDays: -1 })).rejects.toThrow();
    await expect(service.cleanup({ retentionDays: Number.POSITIVE_INFINITY })).rejects.toThrow();
  });
});
