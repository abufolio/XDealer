import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** Owner-approved M1 refresh-token values (approved 2026-12-21). */
export const REFRESH_TOKEN_BYTES = 32;
export const REFRESH_TOKEN_LENGTH = 43;
export const REFRESH_TOKEN_HASH_LENGTH = 64;
export const REFRESH_INACTIVITY_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_ABSOLUTE_MS = 90 * 24 * 60 * 60 * 1000;

const BASE64URL_43 = /^[A-Za-z0-9_-]{43}$/;
const LOWERCASE_HEX_64 = /^[0-9a-f]{64}$/;

export interface GeneratedRefreshToken {
  readonly token: string;
  readonly tokenHash: string;
}

/** Generate 32 CSPRNG bytes in canonical unpadded base64url form. */
export function generateRefreshToken(): GeneratedRefreshToken {
  const token = randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
  return Object.freeze({ token, tokenHash: hashRefreshToken(token) });
}

/** SHA-256 over the decoded original 32 bytes, as lowercase 64-char hex. */
export function hashRefreshToken(token: string): string {
  const decoded = Buffer.from(token, 'base64url');
  if (decoded.length !== REFRESH_TOKEN_BYTES) {
    throw new Error('Refresh token must decode to exactly 32 bytes.');
  }
  return createHash('sha256').update(decoded).digest('hex');
}

/**
 * Accept only the single canonical encoding of a 32-byte token.
 * Padding, alternate trailing bits, wrong length and non-base64url input reject.
 */
export function canonicalRefreshToken(value: unknown): string | null {
  if (
    typeof value !== 'string' ||
    value.length !== REFRESH_TOKEN_LENGTH ||
    !BASE64URL_43.test(value)
  ) {
    return null;
  }
  const decoded = Buffer.from(value, 'base64url');
  if (decoded.length !== REFRESH_TOKEN_BYTES) {
    return null;
  }
  return decoded.toString('base64url') === value ? value : null;
}

/** Constant-time comparison for fixed-size lowercase SHA-256 hex digests. */
export function constantTimeEqualHash(left: unknown, right: unknown): boolean {
  if (
    typeof left !== 'string' ||
    typeof right !== 'string' ||
    !LOWERCASE_HEX_64.test(left) ||
    !LOWERCASE_HEX_64.test(right)
  ) {
    return false;
  }
  return timingSafeEqual(Buffer.from(left, 'ascii'), Buffer.from(right, 'ascii'));
}

/**
 * New refresh-token expiry: `min(now + 30 days, session absolute expiry)`.
 * `UserSession.expiresAt` is the absolute session boundary.
 */
export function refreshTokenExpiry(now: Date, sessionAbsoluteExpiresAt: Date): Date {
  const nowMs = now.getTime();
  const absoluteMs = sessionAbsoluteExpiresAt.getTime();
  if (!Number.isFinite(nowMs) || !Number.isFinite(absoluteMs)) {
    throw new Error('Invalid refresh-token expiry input.');
  }
  return new Date(Math.min(nowMs + REFRESH_INACTIVITY_MS, absoluteMs));
}
