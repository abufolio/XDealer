import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export const OTP_TTL_MS = 5 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
export const VERIFICATION_GRANT_TTL_MS = 5 * 60 * 1000;

export function generateOtpCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export function hashOtp(
  secret: string,
  keyVersion: number,
  phone: string,
  purpose: string,
  code: string,
): string {
  return createHmac('sha256', secret)
    .update(`${keyVersion}:${phone}:${purpose}:${code}`)
    .digest('hex');
}

export function verifyOtpHash(
  secret: string,
  keyVersion: number,
  phone: string,
  purpose: string,
  code: string,
  expectedHash: string,
): boolean {
  const actual = Buffer.from(hashOtp(secret, keyVersion, phone, purpose, code), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(actual, expected);
}

export function generateVerificationGrant(): { raw: string; hash: string } {
  const rawBytes = randomBytes(32);
  const raw = rawBytes.toString('base64url');
  const hash = createHash('sha256').update(rawBytes).digest('hex');
  return { raw, hash };
}

export function hashVerificationGrant(raw: string): string | null {
  let bytes: Buffer;
  try {
    bytes = Buffer.from(raw, 'base64url');
  } catch {
    return null;
  }
  if (bytes.length !== 32) {
    return null;
  }
  // Re-encode to ensure canonical unpadded Base64URL input.
  if (bytes.toString('base64url') !== raw) {
    return null;
  }
  return createHash('sha256').update(bytes).digest('hex');
}
