import { describe, expect, it } from 'vitest';

import { companyInitials } from './initials';

describe('companyInitials', () => {
  it('uses the first letters of the first two words', () => {
    expect(companyInitials('Alpha Dealer')).toBe('AD');
    expect(companyInitials('Beta Savdo')).toBe('BS');
    expect(companyInitials('Epsilon Trading Company With A Very Long Name')).toBe('ET');
  });

  it('supports Cyrillic and other Unicode names', () => {
    expect(companyInitials('Альфа Дистрибуция')).toBe('АД');
    expect(companyInitials('Ёлка Маркет')).toBe('ЁМ');
    expect(companyInitials('O‘zbek Savdo')).toBe('OS');
  });

  it('handles punctuation, extra spaces and single words', () => {
    expect(companyInitials('  alpha   dealer  ')).toBe('AD');
    expect(companyInitials('Dealer-One')).toBe('DO');
    expect(companyInitials('Namangan')).toBe('N');
  });

  it('returns an empty string when there are no letters', () => {
    expect(companyInitials('')).toBe('');
    expect(companyInitials('   ')).toBe('');
    expect(companyInitials(null)).toBe('');
    expect(companyInitials('---')).toBe('');
  });
});
