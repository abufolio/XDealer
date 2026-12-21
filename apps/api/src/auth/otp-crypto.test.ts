import { describe, it, expect } from 'vitest';
import {
  generateOtpCode,
  hashOtp,
  verifyOtpHash,
  generateVerificationGrant,
  hashVerificationGrant,
} from './otp-crypto.js';

describe('otp-crypto', () => {
  it('generates a 6-digit code', () => {
    const code = generateOtpCode();
    expect(code).toMatch(/^[0-9]{6}$/);
  });
  it('verifies matching HMAC', () => {
    const hash = hashOtp('secret', 1, '+1', 'login', '123456');
    expect(verifyOtpHash('secret', 1, '+1', 'login', '123456', hash)).toBe(true);
    expect(verifyOtpHash('secret', 1, '+1', 'login', '000000', hash)).toBe(false);
  });
  it('rejects wrong key version', () => {
    const hash = hashOtp('secret', 1, '+1', 'login', '123456');
    expect(verifyOtpHash('secret', 2, '+1', 'login', '123456', hash)).toBe(false);
  });
  it('hashes verification grants canonically', () => {
    const { raw, hash } = generateVerificationGrant();
    expect(hashVerificationGrant(raw)).toBe(hash);
    expect(hashVerificationGrant(raw + '=')).toBeNull();
  });
});
