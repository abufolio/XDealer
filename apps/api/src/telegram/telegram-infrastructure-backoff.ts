export const TELEGRAM_INFRASTRUCTURE_BACKOFF_DELAYS = [1, 2, 4, 8, 16, 30] as const;
export const TELEGRAM_INFRASTRUCTURE_BACKOFF_MAX_SECONDS = 30 as const;

export interface InfrastructureBackoffState {
  consecutiveFailures: number;
}

/**
 * Validate and normalize an injected jitter value.
 *
 * The value is accepted in milliseconds. Invalid, non-finite, negative or
 * oversized values become zero. The returned value is always a safe integer
 * number of milliseconds.
 */
export function normalizeInfrastructureJitterMs(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  if (!Number.isInteger(value) || value < 0) {
    return 0;
  }
  return Math.min(999, value);
}

export function nextInfrastructureDelaySeconds(
  state: InfrastructureBackoffState,
  jitterMs: unknown = 0,
): number {
  const failures = state.consecutiveFailures;
  if (!Number.isInteger(failures) || failures < 0) {
    throw new Error('Telegram infrastructure failure count is invalid.');
  }
  if (failures === 0) {
    throw new Error('Telegram infrastructure backoff requires a recorded failure.');
  }
  const index = Math.min(failures - 1, TELEGRAM_INFRASTRUCTURE_BACKOFF_DELAYS.length - 1);
  const base = TELEGRAM_INFRASTRUCTURE_BACKOFF_DELAYS[index] ?? 30;
  const jitter = normalizeInfrastructureJitterMs(jitterMs) / 1000;
  // The total delay, including jitter, may never exceed the approved maximum.
  const maximumJitter = TELEGRAM_INFRASTRUCTURE_BACKOFF_MAX_SECONDS - base;
  const boundedJitter = Math.min(jitter, Math.max(0, maximumJitter));
  const delay = base + boundedJitter;
  if (delay > TELEGRAM_INFRASTRUCTURE_BACKOFF_MAX_SECONDS) {
    return TELEGRAM_INFRASTRUCTURE_BACKOFF_MAX_SECONDS;
  }
  return delay;
}

export function resetInfrastructureBackoff(state: InfrastructureBackoffState): void {
  state.consecutiveFailures = 0;
}

export function incrementInfrastructureBackoff(state: InfrastructureBackoffState): void {
  if (!Number.isInteger(state.consecutiveFailures) || state.consecutiveFailures < 0) {
    state.consecutiveFailures = 0;
  }
  state.consecutiveFailures += 1;
}