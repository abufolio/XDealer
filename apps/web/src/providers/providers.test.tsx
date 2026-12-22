import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { ApiError } from '../lib/api/errors';
import { getLocalizedApiErrorMessage } from '../lib/api/error-messages';
import {
  DEFAULT_LOCALE,
  LOCALE_STORAGE_KEY,
  isLocale,
} from '../lib/locale/types';
import { DICTIONARIES, getDictionary } from '../messages';
import { LocaleProvider, useLocale } from './LocaleProvider';

function shapeOf(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(shapeOf);
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, shapeOf(record[key])]),
    );
  }
  return typeof value;
}

function LocaleProbe() {
  const { locale, dict, setLocale } = useLocale();
  return (
    <div>
      <span data-testid="locale">{locale}</span>
      <span data-testid="title">{dict.auth.title}</span>
      <button type="button" onClick={() => setLocale('uz')}>
        UZ
      </button>
      <button type="button" onClick={() => setLocale('ru')}>
        RU
      </button>
    </div>
  );
}

afterEach(() => {
  window.localStorage.clear();
  document.documentElement.lang = 'uz-Latn';
});

describe('localization foundation', () => {
  it('keeps Uzbek as default and Russian dictionary shapes identical', () => {
    expect(DEFAULT_LOCALE).toBe('uz');
    expect(LOCALE_STORAGE_KEY).toBe('xdealer.landing.locale');
    expect(isLocale('uz')).toBe(true);
    expect(isLocale('ru')).toBe(true);
    expect(isLocale('en')).toBe(false);
    expect(isLocale(null)).toBe(false);
    expect(shapeOf(DICTIONARIES.ru)).toEqual(shapeOf(DICTIONARIES.uz));
    expect(getDictionary('uz')).toBe(DICTIONARIES.uz);
    expect(getDictionary('ru')).toBe(DICTIONARIES.ru);
  });

  it('provides required application namespaces with non-empty copy in both locales', () => {
    const required = [
      'auth',
      'companies',
      'storeSearch',
      'offers',
      'dealer',
      'contact',
      'validation',
      'loading',
      'empty',
      'apiErrors',
      'permissions',
      'session',
    ] as const;

    for (const locale of ['uz', 'ru'] as const) {
      const dict = getDictionary(locale) as unknown as Record<string, unknown>;
      for (const namespace of required) {
        expect(dict[namespace], `${locale}.${namespace}`).toBeTypeOf('object');
        expect(Object.keys(dict[namespace] as object).length).toBeGreaterThan(0);
      }
    }
  });

  it('loads the stored locale, updates language and storage on switch', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'ru');
    render(
      <LocaleProvider>
        <LocaleProbe />
      </LocaleProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('locale')).toHaveTextContent('ru'));
    expect(screen.getByTestId('title')).toHaveTextContent('Вход в аккаунт');
    expect(document.documentElement.lang).toBe('ru');

    await user.click(screen.getByRole('button', { name: 'UZ' }));
    expect(screen.getByTestId('locale')).toHaveTextContent('uz');
    expect(screen.getByTestId('title')).toHaveTextContent('Hisobingizga kirish');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('uz');
    expect(document.documentElement.lang).toBe('uz-Latn');
  });

  it('selects localized API errors by code and never returns raw server text', () => {
    const error = new ApiError({
      status: 401,
      code: 'AUTH_REFRESH_REUSE',
      serverMessage: 'SENSITIVE_SERVER_DIAGNOSTIC_TOKEN=do-not-show',
    });

    const uz = getLocalizedApiErrorMessage(error, 'uz');
    const ru = getLocalizedApiErrorMessage(error, 'ru');
    expect(uz).toBe(getDictionary('uz').apiErrors.refreshReuse);
    expect(ru).toBe(getDictionary('ru').apiErrors.refreshReuse);
    expect(uz).not.toContain('SENSITIVE_SERVER_DIAGNOSTIC_TOKEN');
    expect(ru).not.toContain('SENSITIVE_SERVER_DIAGNOSTIC_TOKEN');

    expect(getLocalizedApiErrorMessage({ code: 'NETWORK_ERROR', status: 0 }, 'uz')).toBe(
      getDictionary('uz').apiErrors.network,
    );
    expect(getLocalizedApiErrorMessage({ code: 'CONTACT_RATE_LIMITED', status: 429 }, 'ru')).toBe(
      getDictionary('ru').apiErrors.rateLimited,
    );
    expect(getLocalizedApiErrorMessage({ code: 'UNKNOWN_CODE', status: 503 }, 'uz')).toBe(
      getDictionary('uz').apiErrors.serviceUnavailable,
    );
    expect(getLocalizedApiErrorMessage({ code: 'UNKNOWN_CODE', status: 422 }, 'ru')).toBe(
      getDictionary('ru').apiErrors.validation,
    );
    expect(getLocalizedApiErrorMessage({ code: 'UNKNOWN_CODE', status: 418 }, 'uz')).toBe(
      getDictionary('uz').apiErrors.generic,
    );
  });
});
