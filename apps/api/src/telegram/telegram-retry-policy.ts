export const TELEGRAM_RETRY_MAX_ATTEMPTS = 5 as const;

const RETRY_BASE_SECONDS: readonly number[] = [2, 4, 8, 16];

const MAX_DELAY_SECONDS = 366 * 24 * 60 * 60;

export interface RetryDelayResult {
  readonly delaySeconds: number;
  readonly terminal: boolean;
}

export function computeRetryDelaySeconds(attempt: number, jitterMs = 0): RetryDelayResult {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > TELEGRAM_RETRY_MAX_ATTEMPTS) {
    throw new Error('Telegram retry attempt is invalid.');
  }
  if (!Number.isInteger(jitterMs) || jitterMs < 0 || jitterMs > 999) {
    throw new Error('Telegram retry jitter is invalid.');
  }
  if (attempt >= TELEGRAM_RETRY_MAX_ATTEMPTS) {
    return { delaySeconds: 0, terminal: true };
  }
  const base = RETRY_BASE_SECONDS[attempt - 1];
  if (base === undefined) {
    throw new Error('Telegram retry base delay is missing.');
  }
  const delaySeconds = base + jitterMs / 1000;
  if (delaySeconds > MAX_DELAY_SECONDS) {
    throw new Error('Telegram retry delay exceeds the repository bound.');
  }
  return { delaySeconds, terminal: false };
}

/**
 * Combine a computed backoff delay with a provider-directed retry_after value.
 *
 * Invalid retry_after values (undefined, zero, negative, NaN, Infinity,
 * non-number, malformed) fall back to the ordinary bounded backoff. A valid
 * delay is applied as max(backoff, retryAfter). A combined delay that exceeds
 * the representable repository bound is rejected.
 */
export function applyRetryAfter(delaySeconds: number, retryAfterSeconds: unknown): number {
  if (typeof retryAfterSeconds !== 'number' || !Number.isFinite(retryAfterSeconds) || retryAfterSeconds <= 0) {
    // Invalid retry_after: keep ordinary backoff unchanged.
    if (!Number.isFinite(delaySeconds) || delaySeconds <= 0) {
      throw new Error('Telegram retry delay is invalid.');
    }
    return delaySeconds;
  }
  if (!Number.isFinite(delaySeconds) || delaySeconds <= 0) {
    throw new Error('Telegram retry delay is invalid.');
  }
  const combined = Math.max(delaySeconds, retryAfterSeconds);
  if (combined > MAX_DELAY_SECONDS) {
    throw new Error('Telegram retry_after exceeds the repository bound.');
  }
  return combined;
}