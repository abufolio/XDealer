import { describe, expect, it } from 'vitest';

import {
  incrementInfrastructureBackoff,
  nextInfrastructureDelaySeconds,
  normalizeInfrastructureJitterMs,
  resetInfrastructureBackoff,
  type InfrastructureBackoffState,
} from './telegram-infrastructure-backoff.js';

describe('telegram infrastructure backoff', () => {
  it('produces the approved progression', () => {
    const state: InfrastructureBackoffState = { consecutiveFailures: 0 };
    const delays: number[] = [];
    for (let i = 0; i < 8; i += 1) {
      incrementInfrastructureBackoff(state);
      delays.push(nextInfrastructureDelaySeconds(state, 0));
    }
    expect(delays).toEqual([1, 2, 4, 8, 16, 30, 30, 30]);
  });

  it('caps total delay at 30 seconds including jitter', () => {
    const state: InfrastructureBackoffState = { consecutiveFailures: 6 };
    expect(nextInfrastructureDelaySeconds(state, 999)).toBe(30);
    const state2: InfrastructureBackoffState = { consecutiveFailures: 5 };
    expect(nextInfrastructureDelaySeconds(state2, 999)).toBeLessThanOrEqual(30);
  });

  it('resets only on explicit reset', () => {
    const state: InfrastructureBackoffState = { consecutiveFailures: 3 };
    resetInfrastructureBackoff(state);
    expect(state.consecutiveFailures).toBe(0);
  });

  it('validates jitter values', () => {
    expect(normalizeInfrastructureJitterMs(100)).toBe(100);
    expect(normalizeInfrastructureJitterMs(-1)).toBe(0);
    expect(normalizeInfrastructureJitterMs(1.5)).toBe(0);
    expect(normalizeInfrastructureJitterMs(Number.NaN)).toBe(0);
    expect(normalizeInfrastructureJitterMs(Number.POSITIVE_INFINITY)).toBe(0);
    expect(normalizeInfrastructureJitterMs('100' as unknown)).toBe(0);
  });

  it('rejects delay computation before a failure is recorded', () => {
    expect(() => nextInfrastructureDelaySeconds({ consecutiveFailures: 0 }, 0)).toThrow();
  });
});