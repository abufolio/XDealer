import { describe, expect, it } from 'vitest';

import {
  formatDecimalString,
  formatMoney,
  INVALID_DECIMAL,
} from './money';

describe('exact decimal money formatting', () => {
  it('formats integer decimal strings with thousands separators', () => {
    expect(formatDecimalString('12500', 'uz')).toBe('12 500');
    expect(formatDecimalString('999', 'uz')).toBe('999');
    expect(formatDecimalString('1000', 'uz')).toBe('1 000');
    expect(formatDecimalString('0', 'uz')).toBe('0');
    expect(formatDecimalString('1234567890', 'uz')).toBe('1 234 567 890');
  });

  it('preserves two-decimal prices and trailing zeros returned by the API', () => {
    expect(formatDecimalString('12500.00', 'uz')).toBe('12 500,00');
    expect(formatDecimalString('12500.50', 'uz')).toBe('12 500,50');
    expect(formatDecimalString('0.000001', 'uz')).toBe('0,000001');
  });

  it('formats six-decimal normalized prices without binary arithmetic', () => {
    expect(formatDecimalString('2083.333333', 'uz')).toBe('2 083,333333');
    expect(formatMoney('2083.333333', 'uz', { currency: 'UZS' })).toBe(
      '2 083,333333 UZS',
    );
    expect(formatMoney('2083.000000', 'uz', { currency: 'UZS', trimTrailingZeros: true })).toBe(
      '2 083 UZS',
    );
    expect(formatMoney('2083.330000', 'uz', { currency: 'UZS', trimTrailingZeros: true })).toBe(
      '2 083,33 UZS',
    );
  });

  it('keeps large amounts exact beyond Number safe integer precision', () => {
    expect(formatDecimalString('12345678901234567890.123456', 'uz')).toBe(
      '12 345 678 901 234 567 890,123456',
    );
    expect(formatDecimalString('900719925474099312345.50', 'uz')).toBe(
      '900 719 925 474 099 312 345,50',
    );
  });

  it('uses Uzbek and Russian locale separators', () => {
    expect(formatDecimalString('1234567.89', 'uz')).toBe('1 234 567,89');
    expect(formatDecimalString('1234567.89', 'ru')).toBe('1\u00A0234\u00A0567,89');
    expect(formatMoney('12500.00', 'ru', { currency: 'UZS' })).toBe(
      '12\u00A0500,00 UZS',
    );
  });

  it('handles invalid decimal strings safely', () => {
    const invalid = [
      '',
      '   ',
      'abc',
      '12,5',
      '1e5',
      'NaN',
      'Infinity',
      '.5',
      '1.',
      '12.3.4',
      '--1',
      '+',
    ];
    for (const value of invalid) {
      expect(formatDecimalString(value, 'uz'), value).toBeNull();
      expect(formatMoney(value, 'uz', { currency: 'UZS' }), value).toBe(INVALID_DECIMAL);
    }
  });

  it('supports a leading sign and normalizes redundant integer zeros', () => {
    expect(formatDecimalString('-12500.00', 'uz')).toBe('-12 500,00');
    expect(formatDecimalString('00012500.00', 'uz')).toBe('12 500,00');
    expect(formatDecimalString('000', 'uz')).toBe('0');
  });
});
