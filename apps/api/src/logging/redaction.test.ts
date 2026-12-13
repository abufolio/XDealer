import { describe, expect, it } from 'vitest';

import { REDACTED, redactString, redactValue } from './redaction.js';

describe('redactString', () => {
  it('removes a bearer token', () => {
    expect(redactString('Authorization: Bearer abc.def-123_ghi')).toBe(
      `Authorization: Bearer ${REDACTED}`,
    );
  });

  it('removes a JWT', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N';
    expect(redactString(`token ${jwt}`)).toBe(`token ${REDACTED}`);
  });

  it('removes a database password from a URL', () => {
    expect(redactString('postgresql://xdealer:db-secret@db.internal:5432/xdealer')).toBe(
      `postgresql://${REDACTED}@db.internal:5432/xdealer`,
    );
  });

  it('removes a key=value pair', () => {
    expect(redactString('login failed password=hunter2&user=ali')).toBe(
      `login failed password=${REDACTED}&user=ali`,
    );
  });

  it('keeps text without secrets', () => {
    expect(redactString('GET /api/v1/health 200')).toBe('GET /api/v1/health 200');
  });

  it('truncates a very long string', () => {
    const long = 'a'.repeat(5000);
    expect(redactString(long)).toHaveLength(2000 + '[truncated]'.length);
  });
});

describe('redactValue', () => {
  it('replaces sensitive keys at any depth', () => {
    const value = redactValue({
      requestId: 'req_1',
      password: 'marker-password',
      nested: { authorization: 'Bearer marker-token', cookie: 'session=marker-cookie' },
      list: [{ apiKey: 'marker-api-key', name: 'visible' }],
    });

    expect(JSON.stringify(value)).not.toContain('marker-password');
    expect(JSON.stringify(value)).not.toContain('marker-token');
    expect(JSON.stringify(value)).not.toContain('marker-cookie');
    expect(JSON.stringify(value)).not.toContain('marker-api-key');
    expect(value).toEqual({
      requestId: 'req_1',
      password: REDACTED,
      nested: { authorization: REDACTED, cookie: REDACTED },
      list: [{ apiKey: REDACTED, name: 'visible' }],
    });
  });

  it('scrubs a secret inside a plain string value', () => {
    const value = redactValue({ note: 'OTP token=123456 rejected' });

    expect(JSON.stringify(value)).not.toContain('123456');
  });

  it('does not change the input object', () => {
    const input = { password: 'marker-password' };
    redactValue(input);

    expect(input.password).toBe('marker-password');
  });

  it('keeps primitives and ISO dates', () => {
    expect(redactValue(42)).toBe(42);
    expect(redactValue(true)).toBe(true);
    expect(redactValue(null)).toBe(null);
    expect(redactValue(new Date('2026-12-03T10:15:30Z'))).toBe('2026-12-03T10:15:30.000Z');
  });

  it('redacts an error message and keeps the stack on the server', () => {
    const value = redactValue(new Error('failed password=marker-error-secret'));

    expect(value).toMatchObject({ name: 'Error', message: `failed password=${REDACTED}` });
    expect(JSON.stringify(value)).not.toContain('marker-error-secret');
  });

  it('marks a circular reference instead of throwing', () => {
    const input: Record<string, unknown> = { name: 'root' };
    input['self'] = input;

    expect(() => redactValue(input)).not.toThrow();
    expect(JSON.stringify(redactValue(input))).toContain('[Circular]');
  });

  it('stops at the depth limit', () => {
    const value = redactValue({ a: { b: { c: { d: { e: { f: { g: 'deep' } } } } } } });

    expect(JSON.stringify(value)).toContain('[Truncated]');
  });

  it('limits a long array', () => {
    const value = redactValue(Array.from({ length: 50 }, (_, index) => index));

    expect(Array.isArray(value)).toBe(true);
    expect(value).toHaveLength(20);
  });
});
