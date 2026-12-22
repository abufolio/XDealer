import { describe, expect, it } from 'vitest';

import {
  formatUzbekPhoneInput,
  normalizePhone,
  normalizeUzbekPhone,
} from './phone';
import { validateReturnPath } from './return-path';

describe('phone helpers', () => {
  it('matches the backend normalization contract', () => {
    expect(normalizePhone('+998901234567')).toBe('+998901234567');
    expect(normalizePhone('998 90 123 45 67')).toBe('+998901234567');
    expect(normalizePhone('123')).toBeNull();
    expect(normalizePhone('')).toBeNull();
    expect(normalizePhone(null)).toBeNull();
  });

  it('formats Uzbek input and normalizes complete local numbers', () => {
    expect(formatUzbekPhoneInput('')).toBe('');
    expect(formatUzbekPhoneInput('90')).toBe('+998 90');
    expect(formatUzbekPhoneInput('901234567')).toBe('+998 90 123 45 67');
    expect(formatUzbekPhoneInput('+998 90 123 45 67')).toBe('+998 90 123 45 67');
    expect(normalizeUzbekPhone('901234567')).toBe('+998901234567');
    expect(normalizeUzbekPhone('+998 90 123 45 67')).toBe('+998901234567');
    expect(normalizeUzbekPhone('12345')).toBeNull();
  });
});

describe('return path validation', () => {
  it('accepts same-origin local paths with query and hash', () => {
    expect(validateReturnPath('/select-company')).toBe('/select-company');
    expect(validateReturnPath('/store/company-1?tab=info#top')).toBe(
      '/store/company-1?tab=info#top',
    );
    expect(validateReturnPath('/dealer/company-2')).toBe('/dealer/company-2');
  });

  it('rejects protocol-relative, external, unsafe, and login paths', () => {
    const unsafe = [
      null,
      undefined,
      '',
      '   ',
      'https://evil.example/steal',
      'http://evil.example',
      '//evil.example',
      '///evil.example',
      '/%2f%2fevil.example',
      '/\\evil.example',
      'javascript:alert(1)',
      'data:text/html,oops',
      'select-company',
      '/login',
      '/login?returnTo=/store/x',
      '/store/line\nbreak',
      '/%E0%A4%A',
    ];
    for (const value of unsafe) {
      expect(validateReturnPath(value), String(value)).toBeNull();
    }
  });
});
