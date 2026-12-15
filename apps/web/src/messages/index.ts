import type { Locale } from '../features/landing/types';
import { ru } from './ru';
import { type Dictionary, uz } from './uz-Latn';

export type { Dictionary };

export const DICTIONARIES: Record<Locale, Dictionary> = {
  uz,
  ru,
};

export function getDictionary(locale: Locale): Dictionary {
  return DICTIONARIES[locale];
}

/** Replaces `{name}` placeholders in a dictionary template. */
export function fillTemplate(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = values[key];
    return value === undefined ? match : String(value);
  });
}
