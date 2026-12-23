import { Inject, Injectable } from '@nestjs/common';

import { CLOCK, type Clock } from '../common/clock.js';
import { OtpRepository } from './otp.repository.js';

export interface OtpCleanupOptions {
  readonly batchSize?: number;
  readonly retentionDays?: number;
  readonly maxBatches?: number;
}

export interface OtpCleanupResult {
  readonly cutoff: string;
  readonly batches: number;
  readonly deletedOtpCodes: number;
  readonly deletedVerificationGrants: number;
  readonly deletedRateLimitAttempts: number;
}

@Injectable()
export class OtpCleanupService {
  constructor(
    @Inject(OtpRepository) private readonly repository: OtpRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async cleanup(options: OtpCleanupOptions = {}): Promise<OtpCleanupResult> {
    const batchSize = options.batchSize ?? 1000;
    const retentionDays = options.retentionDays ?? 7;
    const maxBatches = options.maxBatches ?? 10;
    if (
      !Number.isFinite(batchSize) ||
      !Number.isInteger(batchSize) ||
      batchSize < 1 ||
      batchSize > 10000 ||
      !Number.isFinite(retentionDays) ||
      !Number.isInteger(retentionDays) ||
      retentionDays < 0 ||
      retentionDays > 365 ||
      !Number.isFinite(maxBatches) ||
      !Number.isInteger(maxBatches) ||
      maxBatches < 1 ||
      maxBatches > 100
    ) {
      throw new Error('Invalid cleanup options.');
    }
    const now = this.clock();
    const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
    let batches = 0;
    let deletedOtpCodes = 0;
    let deletedVerificationGrants = 0;
    let deletedRateLimitAttempts = 0;
    for (let i = 0; i < maxBatches; i += 1) {
      const result = await this.repository.transaction((tx) =>
        this.repository.cleanupExpired(tx, cutoff, batchSize),
      );
      batches += 1;
      deletedOtpCodes += result.otpCodes;
      deletedVerificationGrants += result.verificationGrants;
      deletedRateLimitAttempts += result.rateLimitAttempts;
      if (
        result.otpCodes < batchSize &&
        result.verificationGrants < batchSize &&
        result.rateLimitAttempts < batchSize
      ) {
        break;
      }
    }
    return {
      cutoff: cutoff.toISOString(),
      batches,
      deletedOtpCodes,
      deletedVerificationGrants,
      deletedRateLimitAttempts,
    };
  }
}
