import { timingSafeEqual } from 'node:crypto';

import type { TelegramErrorCode, TelegramWebhookSecretResult } from './telegram.types.js';

function resultOk(): TelegramWebhookSecretResult {
  return { ok: true };
}

function resultFailure(code: TelegramErrorCode): TelegramWebhookSecretResult {
  return { ok: false, code };
}

export function validateTelegramWebhookSecret(
  configuredSecret: string | undefined,
  providedHeader: string | readonly string[] | undefined,
): TelegramWebhookSecretResult {
  if (configuredSecret === undefined || configuredSecret === '') {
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

  if (typeof providedHeader !== 'string' || providedHeader === '') {
    return resultFailure('TELEGRAM_WEBHOOK_SECRET_MALFORMED');
  }

  const configuredBuffer = Buffer.from(configuredSecret, 'utf8');
  const providedBuffer = Buffer.from(providedHeader, 'utf8');
  if (configuredBuffer.length === 0 || providedBuffer.length === 0) {
    return resultFailure('TELEGRAM_WEBHOOK_SECRET_EMPTY');
  }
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