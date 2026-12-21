import { describe, it, expect } from 'vitest';
import { normalizePhone } from './phone-normalization.js';

describe('normalizePhone', () => {
  it('normalizes a local number without country code? returns as provided digits', () => {
    // input without + is treated as digits after +
    expect(normalizePhone('998901234567')).toBe('+998901234567');
  });
  it('keeps E.164 input', () => {
    expect(normalizePhone('+998901234567')).toBe('+998901234567');
  });
  it('rejects invalid input', () => {
    expect(normalizePhone('123')).toBeNull();
    expect(normalizePhone('')).toBeNull();
  });
});
