export type Locale = 'uz' | 'ru';

export const DEFAULT_LOCALE: Locale = 'uz';

/** Existing landing language preference key. Keep this value stable. */
export const LOCALE_STORAGE_KEY = 'xdealer.landing.locale';

export function isLocale(value: string | null): value is Locale {
  return value === 'uz' || value === 'ru';
}

export function htmlLangFor(locale: Locale): string {
  return locale === 'uz' ? 'uz-Latn' : 'ru';
}
