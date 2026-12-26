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

export function applyRetryAfter(delaySeconds: number, retryAfterSeconds: number): number {
  if (!Number.isFinite(delaySeconds) || delaySeconds <= 0) {
    throw new Error('Telegram retry delay is invalid.');
  }
  if (
    typeof retryAfterSeconds !== 'number' ||
    !Number.isFinite(retryAfterSeconds) ||
    retryAfterSeconds <= 0
  ) {
    throw new Error('Telegram retry_after is invalid.');
  }
  const combined = Math.max(delaySeconds, retryAfterSeconds);
  if (combined > MAX_DELAY_SECONDS) {
    throw new Error('Telegram retry_after exceeds the repository bound.');
  }
  return combined;
}