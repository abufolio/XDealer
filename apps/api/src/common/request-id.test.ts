import { describe, expect, it } from 'vitest';

import {
  CLIENT_REQUEST_ID_PATTERN,
  generateRequestId,
  resolveRequestId,
} from './request-id.js';

describe('generateRequestId', () => {
  it('uses the documented req_ prefix and a UUID body', () => {
    const id = generateRequestId();

    expect(id).toMatch(/^req_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('returns a new id for every call', () => {
    const ids = new Set(Array.from({ length: 100 }, () => generateRequestId()));

    expect(ids.size).toBe(100);
  });
});

describe('resolveRequestId', () => {
  it('accepts a well-formed client id', () => {
    expect(resolveRequestId('client-req-12345678')).toBe('client-req-12345678');
  });

  it('accepts the shortest and longest client id', () => {
    expect(resolveRequestId('abcdefgh')).toBe('abcdefgh');
    const longest = `a${'b'.repeat(63)}`;
    expect(CLIENT_REQUEST_ID_PATTERN.test(longest)).toBe(true);
    expect(resolveRequestId(longest)).toBe(longest);
  });

  it('replaces a missing header', () => {
    expect(resolveRequestId(undefined)).toMatch(/^req_/);
  });

  it('replaces an empty header', () => {
    expect(resolveRequestId('')).toMatch(/^req_/);
  });

  it('replaces a too short id', () => {
    expect(resolveRequestId('abc')).not.toBe('abc');
  });

  it('replaces a too long id', () => {
    const long = 'a'.repeat(65);
    expect(resolveRequestId(long)).not.toBe(long);
  });

  it('rejects characters that could inject a log line', () => {
    for (const value of [
      'abc def ghi jkl',
      'abcdefgh\n',
      'abcdefgh\r\ninjected',
      'abcdefgh;rm -rf /',
      'abcdefgh\t',
      '"abcdefgh"',
      '../../etc/passwd',
    ]) {
      const resolved = resolveRequestId(value);
      expect(resolved).not.toBe(value);
      expect(resolved).toMatch(/^req_/);
    }
  });

  it('rejects a repeated header', () => {
    const resolved = resolveRequestId(['client-req-12345678', 'other-req-12345678']);

    expect(resolved).toMatch(/^req_/);
  });
});
