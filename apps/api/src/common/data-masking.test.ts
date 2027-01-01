import { describe, expect, it } from 'vitest';

import { maskPhone, maskStir } from './data-masking.js';

describe('maskPhone', () => {
  it.each([
    ['+998901112233', '+**********33'],
    ['+998 90 111 22 33', '+**********33'],
    ['+998-90-111-22-33', '+**********33'],
    ['+998 (90) 111-22-33', '+**********33'],
    ['998901112233', '**********33'],
    ['+12345678', '+******78'],
    ['+123456789012345', '+*************45'],
  ])('masks valid international and local phone formats: %s', (input, expected) => {
    expect(maskPhone(input)).toBe(expected);
  });

  it('does not expose original digits for valid values', () => {
    const masked = maskPhone('+998901112233');
    expect(masked).not.toContain('9989011122');
    expect(masked?.endsWith('33')).toBe(true);
  });

  it.each([
    null,
    undefined,
    '',
    '   ',
    '+99890',
    '1234567',
    '1234567890123456',
    '+098901112233',
    '+998-abc-112233',
    'not-a-phone',
    '++998901112233',
    ['+998901112233'],
    998901112233,
  ])('returns null for null, empty, short or malformed values: %s', (input) => {
    expect(maskPhone(input)).toBeNull();
  });

  it('does not mutate stored data', () => {
    const original = ' +998 90 111 22 33 ';
    const before = String(original);
    maskPhone(original);
    expect(original).toBe(before);
  });
});

describe('maskStir', () => {
  it('reveals only the last two digits for a valid 9-digit STIR', () => {
    expect(maskStir('901000001')).toBe('*******01');
    expect(maskStir(' 123456789 ')).toBe('*******89');
  });

  it('never exposes the original STIR digits', () => {
    const masked = maskStir('901000001');
    expect(masked).not.toContain('9010000');
  });

  it.each([
    null,
    undefined,
    '',
    '   ',
    '12345678',
    '1234567890',
    '90100000a',
    '901 000 001',
    '-901000001',
    '９０１０００００１',
    ['901000001'],
    901000001,
  ])('returns null for null, empty, short or malformed values: %s', (input) => {
    expect(maskStir(input)).toBeNull();
  });
});
