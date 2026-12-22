'use client';

import type { Locale } from '../../lib/locale/types';
import { useLocale } from '../../providers/LocaleProvider';

const LOCALES: Array<{ value: Locale; label: string }> = [
  { value: 'uz', label: 'UZ' },
  { value: 'ru', label: 'RU' },
];

/** Shared language switch for application screens. */
export function LocaleSwitch() {
  const { locale, dict, setLocale } = useLocale();

  return (
    <div className="lang-switch" role="group" aria-label={dict.nav.languageLabel}>
      {LOCALES.map((item) => (
        <button
          key={item.value}
          type="button"
          className={item.value === locale ? 'lang-btn is-active' : 'lang-btn'}
          aria-pressed={item.value === locale}
          lang={item.value === 'uz' ? 'uz-Latn' : 'ru'}
          onClick={() => setLocale(item.value)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
