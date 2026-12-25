import { describe, expect, it } from 'vitest';

import { validateTelegramWebhookSecret } from './telegram-webhook-secret.js';

const VALID_SECRET = 'abc123_-XYZ';

describe('validateTelegramWebhookSecret', () => {
  it('accepts equal valid secrets', () => {
    expect(validateTelegramWebhookSecret(VALID_SECRET, VALID_SECRET)).toEqual({ ok: true });
  });

  it('rejects missing headers', () => {
    expect(validateTelegramWebhookSecret(VALID_SECRET, undefined)).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_MISSING',
    });
  });

  it('rejects malformed and empty headers', () => {
    expect(validateTelegramWebhookSecret(VALID_SECRET, '')).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_MALFORMED',
    });
    expect(validateTelegramWebhookSecret(VALID_SECRET, '   ')).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_MALFORMED',
    });
  });

  it('rejects empty or invalid configured secrets', () => {
    expect(validateTelegramWebhookSecret('', VALID_SECRET)).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_EMPTY',
    });
    expect(validateTelegramWebhookSecret('bad secret', VALID_SECRET)).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_EMPTY',
    });
  });

  it('rejects prohibited characters and whitespace', () => {
    expect(validateTelegramWebhookSecret(VALID_SECRET, 'bad secret')).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_MALFORMED',
    });
    expect(validateTelegramWebhookSecret(VALID_SECRET, 'bad,secret')).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_MALFORMED',
    });
  });

  it('rejects multiple header values', () => {
    expect(validateTelegramWebhookSecret(VALID_SECRET, [VALID_SECRET, VALID_SECRET])).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_MALFORMED',
    });
  });

  it('rejects oversized secrets', () => {
    const oversized = 'a'.repeat(257);
    expect(validateTelegramWebhookSecret(oversized, oversized)).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_EMPTY',
    });
    expect(validateTelegramWebhookSecret(VALID_SECRET, 'a'.repeat(257))).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_MALFORMED',
    });
  });

  it('rejects wrong secrets without leaking values', () => {
    const result = validateTelegramWebhookSecret(VALID_SECRET, 'wrong-secret');
    expect(result).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_INVALID',
    });
    expect(JSON.stringify(result)).not.toContain(VALID_SECRET);
    expect(JSON.stringify(result)).not.toContain('wrong-secret');
  });

  it('handles different lengths safely', () => {
    expect(validateTelegramWebhookSecret(VALID_SECRET, 'short')).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_INVALID',
    });
  });

  it('accepts a single header value', () => {
    expect(validateTelegramWebhookSecret(VALID_SECRET, [VALID_SECRET])).toEqual({ ok: true });
  });

  it('rejects trailing and embedded line terminators and control characters', () => {
    expect(validateTelegramWebhookSecret(`${VALID_SECRET}\n`, VALID_SECRET)).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_EMPTY',
    });
    expect(validateTelegramWebhookSecret(VALID_SECRET, `${VALID_SECRET}\n`)).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_MALFORMED',
    });
    expect(validateTelegramWebhookSecret(VALID_SECRET, `${VALID_SECRET}\r\n`)).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_MALFORMED',
    });
    expect(validateTelegramWebhookSecret(`${VALID_SECRET}\u2028`, VALID_SECRET)).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_EMPTY',
    });
    expect(validateTelegramWebhookSecret(VALID_SECRET, `${VALID_SECRET}\t`)).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_MALFORMED',
    });
  });
});