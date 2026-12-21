import { describe, expect, it } from 'vitest';

import { assertProductionCleanupAllowed, parseCleanupArgs } from './cleanup-otp.js';

describe('cleanup OTP CLI', () => {
  it('parses valid arguments', () => {
    const options = parseCleanupArgs([
      'node',
      'cleanup-otp.js',
      '--batch-size=25',
      '--retention-days',
      '3',
      '--max-batches=4',
      '--confirm-production',
    ]);

    expect(options).toEqual({
      batchSize: 25,
      retentionDays: 3,
      maxBatches: 4,
      confirmProduction: true,
    });
  });

  it('uses documented defaults', () => {
    const options = parseCleanupArgs(['node', 'cleanup-otp.js']);

    expect(options.batchSize).toBe(1000);
    expect(options.retentionDays).toBe(7);
    expect(options.maxBatches).toBe(10);
    expect(options.confirmProduction).toBe(false);
  });

  it('rejects NaN', () => {
    expect(() => parseCleanupArgs(['node', 'cleanup-otp.js', '--batch-size=NaN'])).toThrow();
  });

  it('rejects Infinity', () => {
    expect(() => parseCleanupArgs(['node', 'cleanup-otp.js', '--batch-size=Infinity'])).toThrow();
  });

  it('rejects fractional values', () => {
    expect(() => parseCleanupArgs(['node', 'cleanup-otp.js', '--batch-size=1.5'])).toThrow();
  });

  it('rejects zero or negative batch sizes', () => {
    expect(() => parseCleanupArgs(['node', 'cleanup-otp.js', '--batch-size=0'])).toThrow();
    expect(() => parseCleanupArgs(['node', 'cleanup-otp.js', '--batch-size=-1'])).toThrow();
  });

  it('rejects out-of-range values', () => {
    expect(() => parseCleanupArgs(['node', 'cleanup-otp.js', '--batch-size=10001'])).toThrow();
    expect(() => parseCleanupArgs(['node', 'cleanup-otp.js', '--retention-days=366'])).toThrow();
    expect(() => parseCleanupArgs(['node', 'cleanup-otp.js', '--max-batches=101'])).toThrow();
  });

  it('requires explicit confirmation in production', () => {
    expect(() => assertProductionCleanupAllowed(true, false)).toThrow(/--confirm-production/);
    expect(() => assertProductionCleanupAllowed(true, true)).not.toThrow();
    expect(() => assertProductionCleanupAllowed(false, false)).not.toThrow();
  });
});
