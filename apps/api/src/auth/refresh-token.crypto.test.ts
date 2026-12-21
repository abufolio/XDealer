import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  REFRESH_TOKEN_HASH_LENGTH,
  REFRESH_TOKEN_LENGTH,
  canonicalRefreshToken,
  constantTimeEqualHash,
  generateRefreshToken,
  hashRefreshToken,
  refreshTokenExpiry,
} from './refresh-token.crypto.js';

describe('refresh-token crypto', () => {
  it('generates a canonical 43-character token and 64-char hash', () => {
    const generated = generateRefreshToken();
    expect(generated.token).toHaveLength(REFRESH_TOKEN_LENGTH);
    expect(generated.tokenHash).toHaveLength(REFRESH_TOKEN_HASH_LENGTH);
    expect(canonicalRefreshToken(generated.token)).toBe(generated.token);
    expect(hashRefreshToken(generated.token)).toBe(generated.tokenHash);
  });

  it('hashes decoded bytes, not the ASCII string', () => {
    const token = generateRefreshToken().token;
    const decoded = Buffer.from(token, 'base64url');
    expect(hashRefreshToken(token)).toBe(
      createHash('sha256').update(decoded).digest('hex'),
    );
  });

  it('rejects non-canonical encodings', () => {
    const token = generateRefreshToken().token;
    expect(canonicalRefreshToken(token + '=')).toBeNull();
    expect(canonicalRefreshToken('!'.repeat(43))).toBeNull();
    expect(canonicalRefreshToken('A'.repeat(42))).toBeNull();
    expect(canonicalRefreshToken('')).toBeNull();
  });

  it('compares hashes in constant time only for valid hex', () => {
    const hash = generateRefreshToken().tokenHash;
    expect(constantTimeEqualHash(hash, hash)).toBe(true);
    expect(constantTimeEqualHash(hash, 'x'.repeat(64))).toBe(false);
    expect(constantTimeEqualHash(hash, hash.slice(0, 63))).toBe(false);
  });

  it('computes min expiry', () => {
    const now = new Date('2026-12-21T12:00:00.000Z');
    const soon = new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000);
    const far = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);
    expect(refreshTokenExpiry(now, soon).getTime()).toBe(soon.getTime());
    expect(refreshTokenExpiry(now, far).getTime()).toBe(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  });
});
