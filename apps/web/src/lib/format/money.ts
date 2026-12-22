import type { Locale } from '../locale/types';

/**
 * Exact decimal money formatting.
 *
 * Values are API decimal strings. This module never converts a price to a
 * JavaScript number and never rounds. Original prices keep the exact number of
 * fractional digits returned by the API. Callers may opt into trimming only
 * trailing fractional zeros (for example normalized prices), which removes
 * zeros without changing the numeric value.
 */

export const INVALID_DECIMAL = '—';

const DECIMAL_PATTERN = /^([+-]?)(\d+)(?:\.(\d+))?$/;

interface LocaleSeparators {
  readonly group: string;
  readonly decimal: string;
}

const LOCALE_SEPARATORS: Record<Locale, LocaleSeparators> = {
  uz: { group: ' ', decimal: ',' },
  ru: { group: '\u00A0', decimal: ',' },
};

export interface FormatDecimalOptions {
  /** Remove trailing zeros in the fractional part only. No rounding occurs. */
  readonly trimTrailingZeros?: boolean | undefined;
}

export interface FormatMoneyOptions extends FormatDecimalOptions {
  /** Currency label appended after the exact number, e.g. `UZS`. */
  readonly currency?: string | undefined;
}

function groupIntegerDigits(digits: string, separator: string): string {
  const trimmed = digits.replace(/^0+(?=\d)/, '');
  return trimmed.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
}

/**
 * Format an exact decimal string for the given locale. Returns null for
 * invalid input so callers can show a safe placeholder.
 */
export function formatDecimalString(
  value: string,
  locale: Locale,
  options: FormatDecimalOptions = {},
): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  const match = DECIMAL_PATTERN.exec(trimmed);
  if (match === null) {
    return null;
  }
  const signToken = match[1] ?? '';
  const integerPart = match[2] ?? '';
  let fractionPart = match[3];

  if (options.trimTrailingZeros === true && fractionPart !== undefined) {
    fractionPart = fractionPart.replace(/0+$/, '');
  }

  const { group, decimal } = LOCALE_SEPARATORS[locale];
  const grouped = groupIntegerDigits(integerPart, group);
  const sign = signToken === '-' ? '-' : '';
  const fraction =
    fractionPart !== undefined && fractionPart.length > 0
      ? `${decimal}${fractionPart}`
      : '';
  return `${sign}${grouped}${fraction}`;
}

/**
 * Format an API money string with an optional currency label. Invalid values
 * become the placeholder, never `NaN` or a partial number.
 */
export function formatMoney(
  value: string,
  locale: Locale,
  options: FormatMoneyOptions = {},
): string {
  const formatted = formatDecimalString(value, locale, options);
  if (formatted === null) {
    return INVALID_DECIMAL;
  }
  const currency = options.currency?.trim();
  return currency !== undefined && currency !== ''
    ? `${formatted} ${currency}`
    : formatted;
}
