import { timingSafeEqual } from 'node:crypto';

import type { TelegramErrorCode, TelegramWebhookSecretResult } from './telegram.types.js';

const TELEGRAM_WEBHOOK_SECRET_MIN_LENGTH = 1;
const TELEGRAM_WEBHOOK_SECRET_MAX_LENGTH = 256;
const TELEGRAM_WEBHOOK_SECRET_PATTERN = /^[A-Za-z0-9_-]+$/;

function resultOk(): TelegramWebhookSecretResult {
  return { ok: true };
}

function resultFailure(code: TelegramErrorCode): TelegramWebhookSecretResult {
  return { ok: false, code };
}

function isValidSecret(value: string): boolean {
  return (
    value.length >= TELEGRAM_WEBHOOK_SECRET_MIN_LENGTH &&
    value.length <= TELEGRAM_WEBHOOK_SECRET_MAX_LENGTH &&
    TELEGRAM_WEBHOOK_SECRET_PATTERN.test(value)
  );
}

/**
 * The future HTTP ingress must inspect raw header occurrences before framework
 * normalization. This function receives an already normalized header value and
 * cannot detect two raw `X-Telegram-Bot-Api-Secret-Token` headers by itself.
 */
export function validateTelegramWebhookSecret(
  configuredSecret: string | undefined,
  providedHeader: string | readonly string[] | undefined,
): TelegramWebhookSecretResult {
  if (configuredSecret === undefined || !isValidSecret(configuredSecret)) {
    return resultFailure('TELEGRAM_WEBHOOK_SECRET_EMPTY');
  }

  if (providedHeader === undefined) {
    return resultFailure('TELEGRAM_WEBHOOK_SECRET_MISSING');
  }

  if (Array.isArray(providedHeader)) {
    if (providedHeader.length !== 1) {
      return resultFailure('TELEGRAM_WEBHOOK_SECRET_MALFORMED');
    }
    return validateTelegramWebhookSecret(configuredSecret, providedHeader[0]);
  }

  if (typeof providedHeader !== 'string' || !isValidSecret(providedHeader)) {
    return resultFailure('TELEGRAM_WEBHOOK_SECRET_MALFORMED');
  }

  const configuredBuffer = Buffer.from(configuredSecret, 'utf8');
  const providedBuffer = Buffer.from(providedHeader, 'utf8');
  if (configuredBuffer.length !== providedBuffer.length) {
    return resultFailure('TELEGRAM_WEBHOOK_SECRET_INVALID');
  }

  return timingSafeEqual(configuredBuffer, providedBuffer)
    ? resultOk()
    : resultFailure('TELEGRAM_WEBHOOK_SECRET_INVALID');
}

export function isTelegramWebhookSecretValid(
  configuredSecret: string | undefined,
  providedHeader: string | readonly string[] | undefined,
): boolean {
  return validateTelegramWebhookSecret(configuredSecret, providedHeader).ok;
}

export const validateWebhookSecret = validateTelegramWebhookSecret;
export const isWebhookSecretValid = isTelegramWebhookSecretValid;
export const compareTelegramWebhookSecret = validateTelegramWebhookSecret;