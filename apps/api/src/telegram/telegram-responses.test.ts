import { describe, expect, it } from 'vitest';

import {
  buildTelegramResponse,
  telegramResponseBuilders,
} from './telegram-responses.js';

const kinds = [
  'start',
  'help',
  'settings',
  'languageSelection',
  'linkSuccess',
  'linkConflict',
  'linkExpired',
] as const;

describe('telegram responses', () => {
  it('builds every response for both locales', () => {
    for (const locale of ['uz-Latn', 'ru'] as const) {
      for (const kind of kinds) {
        const value = buildTelegramResponse(kind, locale);
        expect(typeof value).toBe('string');
        expect(value.length).toBeGreaterThan(0);
      }
    }
  });

  it('uses explicit placeholders when links are absent', () => {
    const value = telegramResponseBuilders.start('uz-Latn');
    expect(value).toContain('[MINI_APP_URL]');
  });

  it('interpolates provided links', () => {
    const value = telegramResponseBuilders.start('ru', {
      miniAppUrl: 'https://example.invalid/app',
    });
    expect(value).toContain('https://example.invalid/app');
  });

  it('does not include personal data or secrets', () => {
    const value = buildTelegramResponse('linkConflict', 'uz-Latn');
    expect(value).not.toMatch(/phone|token|secret|password/i);
  });
});