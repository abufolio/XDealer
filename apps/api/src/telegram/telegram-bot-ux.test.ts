import { describe, expect, it } from 'vitest';

import {
  TELEGRAM_PHASE1B_MESSAGES,
  getPhase1bMessage,
  buildLanguageKeyboard,
  resolveTelegramLocale,
  languageLabel,
} from './telegram-bot-ux.js';
import type { TelegramReplyPlan } from './telegram-bot-ux.js';

describe('telegram Phase 1B UX', () => {
  it('has complete catalog parity', () => {
    const uz = Object.keys(TELEGRAM_PHASE1B_MESSAGES['uz-Latn']);
    const ru = Object.keys(TELEGRAM_PHASE1B_MESSAGES.ru);
    expect(uz).toEqual(ru);
    for (const key of uz) {
      expect(TELEGRAM_PHASE1B_MESSAGES['uz-Latn'][key as keyof typeof TELEGRAM_PHASE1B_MESSAGES['uz-Latn']].length).toBeGreaterThan(0);
      expect(TELEGRAM_PHASE1B_MESSAGES.ru[key as keyof typeof TELEGRAM_PHASE1B_MESSAGES.ru].length).toBeGreaterThan(0);
    }
  });

  it('builds first-time bilingual welcome', () => {
    const value = getPhase1bMessage('firstTimeWelcome', 'uz-Latn');
    expect(value).toContain('tilni tanlang');
    expect(value).toContain('выберите язык');
  });

  it('builds help in both languages', () => {
    expect(getPhase1bMessage('help', 'uz-Latn')).toContain('/settings — Tilni o‘zgartirish');
    expect(getPhase1bMessage('help', 'ru')).toContain('/settings — Изменить язык');
  });

  it('marks selected language in keyboard', () => {
    const keyboard = buildLanguageKeyboard('ru');
    expect(keyboard[0]?.[1]?.text).toContain('✅');
    expect(keyboard[0]?.[0]?.text).toContain('🇺🇿');
    expect(keyboard[0]?.[0]?.callbackData).toBe('lang:uz-Latn');
    expect(keyboard[0]?.[1]?.callbackData).toBe('lang:ru');
  });

  it('resolves locale priority', () => {
    expect(resolveTelegramLocale({ chatLanguage: 'ru', linkedUserLanguage: 'uz-Latn', isFirstTime: true })).toEqual({
      kind: 'locale',
      locale: 'ru',
      source: 'chat',
    });
    expect(resolveTelegramLocale({ chatLanguage: null, linkedUserLanguage: 'uz-Latn', isFirstTime: true })).toEqual({
      kind: 'locale',
      locale: 'uz-Latn',
      source: 'linked',
    });
    expect(resolveTelegramLocale({ chatLanguage: null, linkedUserLanguage: null, isFirstTime: true })).toEqual({
      kind: 'bilingual',
    });
    expect(resolveTelegramLocale({ chatLanguage: null, linkedUserLanguage: null, isFirstTime: false })).toEqual({
      kind: 'locale',
      locale: 'uz-Latn',
      source: 'fallback',
    });
  });

  it('has no unresolved placeholders', () => {
    for (const locale of ['uz-Latn', 'ru'] as const) {
      for (const key of Object.keys(TELEGRAM_PHASE1B_MESSAGES[locale]) as (keyof (typeof TELEGRAM_PHASE1B_MESSAGES)[typeof locale])[]) {
        const value = getPhase1bMessage(key, locale, { language: languageLabel(locale) });
        expect(value).not.toMatch(/\[(MINI_APP_URL|SUPPORT_URL)\]/);
      }
    }
  });

  it('supports ordered reply plan type', () => {
    const plan: TelegramReplyPlan = {
      kind: 'answerThenSend',
      callback: { callbackQueryId: 'cb-1' },
      message: { chatId: 1, text: 'ok' },
    };
    expect(plan.kind).toBe('answerThenSend');
  });
});
it('uses the approved fallback for an unsupported locale at an untyped boundary', () => {
  const untrusted: unknown = { chatLanguage: 'de', linkedUserLanguage: 'fr', isFirstTime: false };
  expect(resolveTelegramLocale(untrusted as Parameters<typeof resolveTelegramLocale>[0])).toEqual({
    kind: 'locale', locale: 'uz-Latn', source: 'fallback',
  });
});
