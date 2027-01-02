import { describe, expect, it } from 'vitest';

import { applyRetryAfter, computeRetryDelaySeconds } from './telegram-retry-policy.js';

describe('telegram retry policy', () => {
  it('returns approved delays for attempts 1 through 4', () => {
    expect(computeRetryDelaySeconds(1, 0).delaySeconds).toBe(2);
    expect(computeRetryDelaySeconds(2, 0).delaySeconds).toBe(4);
    expect(computeRetryDelaySeconds(3, 0).delaySeconds).toBe(8);
    expect(computeRetryDelaySeconds(4, 0).delaySeconds).toBe(16);
  });

  it('marks attempt 5 as terminal', () => {
    expect(computeRetryDelaySeconds(5, 0).terminal).toBe(true);
  });

  it('adds bounded jitter', () => {
    const result = computeRetryDelaySeconds(1, 999);
    expect(result.delaySeconds).toBeCloseTo(2.999, 3);
  });

  it('rejects invalid attempt and jitter', () => {
    expect(() => computeRetryDelaySeconds(0, 0)).toThrow();
    expect(() => computeRetryDelaySeconds(6, 0)).toThrow();
    expect(() => computeRetryDelaySeconds(1, -1)).toThrow();
    expect(() => computeRetryDelaySeconds(1, 1000)).toThrow();
  });

  it('applies retry_after as max', () => {
    expect(applyRetryAfter(2, 10)).toBe(10);
    expect(applyRetryAfter(10, 2)).toBe(10);
  });

  it('falls back to ordinary backoff for invalid retry_after', () => {
    expect(applyRetryAfter(2, 0)).toBe(2);
    expect(applyRetryAfter(2, -5)).toBe(2);
    expect(applyRetryAfter(2, Number.NaN)).toBe(2);
    expect(applyRetryAfter(2, Number.POSITIVE_INFINITY)).toBe(2);
    expect(applyRetryAfter(2, 'bad' as never)).toBe(2);
    expect(applyRetryAfter(2, undefined as never)).toBe(2);
  });

  it('rejects a combined delay above the representable bound', () => {
    const max = 366 * 24 * 60 * 60;
    expect(() => applyRetryAfter(2, max + 1)).toThrow();
  });
});