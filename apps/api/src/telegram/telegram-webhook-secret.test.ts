import { describe, expect, it } from 'vitest';

import { validateTelegramWebhookSecret } from './telegram-webhook-secret.js';

describe('validateTelegramWebhookSecret', () => {
  it('accepts equal secrets', () => {
    expect(validateTelegramWebhookSecret('abc123', 'abc123')).toEqual({ ok: true });
  });

  it('rejects missing headers', () => {
    expect(validateTelegramWebhookSecret('abc123', undefined)).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_MISSING',
    });
  });

  it('rejects malformed headers', () => {
    expect(validateTelegramWebhookSecret('abc123', '')).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_MALFORMED',
    });
    expect(validateTelegramWebhookSecret('abc123', ['a', 'b'])).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_MALFORMED',
    });
  });

  it('rejects empty configured secrets', () => {
    expect(validateTelegramWebhookSecret('', 'abc123')).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_EMPTY',
    });
    expect(validateTelegramWebhookSecret(undefined, 'abc123')).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_EMPTY',
    });
  });

  it('rejects wrong secrets without leaking values', () => {
    const result = validateTelegramWebhookSecret('secret-a', 'secret-b');
    expect(result).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_INVALID',
    });
    expect(JSON.stringify(result)).not.toContain('secret-a');
    expect(JSON.stringify(result)).not.toContain('secret-b');
  });

  it('handles different lengths safely', () => {
    expect(validateTelegramWebhookSecret('short', 'much-longer-secret')).toMatchObject({
      ok: false,
      code: 'TELEGRAM_WEBHOOK_SECRET_INVALID',
    });
  });

  it('accepts a single duplicated-header entry only when it is the only entry', () => {
    expect(validateTelegramWebhookSecret('abc123', ['abc123'])).toEqual({ ok: true });
  });
});