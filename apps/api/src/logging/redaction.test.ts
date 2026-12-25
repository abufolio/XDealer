import { describe, expect, it } from 'vitest';

import { REDACTED, REDACTION_FAILED, redactString, redactValue } from './redaction.js';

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

  it('scrubs a labelled initData assignment', () => {
    const raw = 'initData=query_id%3DAAmarker%26user%3Dmarker%26hash%3Dmarker';
    const result = redactString(raw);

    expect(result).toBe(`initData=${REDACTED}`);
    expect(result).not.toContain('marker');
  });

  it('scrubs a JSON-style initData field', () => {
    const result = redactString('{"code":"TELEGRAM_INVALID_INIT_DATA","initData":"marker-init-data"}');

    expect(result).not.toContain('marker-init-data');
    expect(result).toContain('"initData":[REDACTED]');
    expect(result).toContain('"code":"TELEGRAM_INVALID_INIT_DATA"');
  });

  it('scrubs telegram launch data and auth hash signatures', () => {
    const raw = `tgWebAppData=query_id%3D1%26hash%3Dmarker&hash=${'a'.repeat(64)}`;
    const result = redactString(raw);

    expect(result).not.toContain('marker');
    expect(result).not.toContain('a'.repeat(64));
    expect(result).toContain(REDACTED);
  });

  it('keeps ordinary diagnostic text', () => {
    expect(redactString('GET /api/v1/products 200 latencyMs=12')).toBe(
      'GET /api/v1/products 200 latencyMs=12',
    );
  });

  describe('raw and encoded Telegram initData values', () => {
    const fakeHash = '0123456789abcdef'.repeat(4);
    const fakeUser = '%7B%22id%22%3A123456789%2C%22first_name%22%3A%22Test%22%7D';
    const rawQuery = `query_id=AAHfakeQueryId&user=${fakeUser}&auth_date=1700000000&hash=${fakeHash}`;
    const encodedQuery =
      `query_id%3DAAHfakeQueryId%26user%3D%257B%2522id%2522%253A123456789%257D` +
      `%26auth_date%3D1700000000%26hash%3D${fakeHash}`;
    const rawMarkers = ['AAHfakeQueryId', fakeUser, 'auth_date=1700000000', fakeHash];

    function expectNoLeak(value: string, markers: readonly string[], label: string): void {
      for (const marker of markers) {
        expect(value.includes(marker), `${label}: sensitive marker leaked`).toBe(false);
      }
    }

    it('redacts the complete raw initData query string', () => {
      const result = redactString(`initData=${rawQuery}`);

      expectNoLeak(result, rawMarkers, 'raw initData');
      expect(result === `initData=${REDACTED}`, 'raw initData not fully redacted').toBe(true);
    });

    it('redacts a raw tgWebAppData query string', () => {
      const result = redactString(`tgWebAppData=${rawQuery}`);

      expectNoLeak(result, rawMarkers, 'raw tgWebAppData');
      expect(result === `tgWebAppData=${REDACTED}`, 'raw tgWebAppData not fully redacted').toBe(true);
    });

    it.each(['InitData', 'INITDATA', 'init_data', 'TgWebAppData', 'TG_WEB_APP_DATA'])(
      'redacts a raw query string with mixed-case key %s',
      (key) => {
        const result = redactString(`${key}=${rawQuery}`);

        expectNoLeak(result, rawMarkers, `mixed-case ${key}`);
        expect(
          result === `${key}=${REDACTED}`,
          'mixed-case initData value not fully redacted',
        ).toBe(true);
      },
    );

    it('redacts the complete URL-encoded initData value', () => {
      const result = redactString(`initData=${encodedQuery}`);

      expectNoLeak(
        result,
        ['AAHfakeQueryId', 'auth_date%3D1700000000', fakeHash],
        'encoded initData',
      );
      expect(result === `initData=${REDACTED}`, 'encoded initData not fully redacted').toBe(true);
    });

    it('preserves unrelated diagnostic query parameters around initData', () => {
      const result = redactString(
        `GET /session?foo=1&initData=${rawQuery}&route=/api/v1/health`,
      );

      expectNoLeak(result, rawMarkers, 'embedded initData');
      expect(
        result === 'GET /session?foo=1&initData=[REDACTED]&route=/api/v1/health',
        'embedded initData redaction changed unrelated text',
      ).toBe(true);
    });

    describe('Telegram WebAppInitData additional fields', () => {
      const fakeReceiver = '987654321';
      const fakeChat = '%7B%22id%22%3A-100123456789%2C%22type%22%3A%22channel%22%7D';
      const fakeJoinRequestId = 'AAHfakeJoinRequestQueryId';
      const fakeSignature = 'ZmFrZVNpZ25hdHVyZVZhbHVlMTIzNDU2Nzg5MA';
      const fields = [
        `receiver=${fakeReceiver}`,
        `chat=${fakeChat}`,
        `chat_join_request_query_id=${fakeJoinRequestId}`,
      ];
      const markers = [fakeReceiver, fakeChat, fakeJoinRequestId, fakeHash, fakeSignature];

      it('redacts receivers, chat and join-request fields right after query_id', () => {
        const raw =
          `query_id=AAHfakeQueryId&${fields[0]}&${fields[1]}&${fields[2]}` +
          `&auth_date=1700000000&hash=${fakeHash}&signature=${fakeSignature}`;
        const result = redactString(`initData=${raw}`);

        expectNoLeak(result, markers, 'additional fields after query_id');
        expect(result === `initData=${REDACTED}`, 'initData not fully redacted').toBe(true);
      });

      it('redacts receivers, chat and join-request fields between user and auth_date', () => {
        const raw =
          `query_id=AAHfakeQueryId&user=${fakeUser}&${fields[0]}&${fields[1]}&${fields[2]}` +
          `&auth_date=1700000000&hash=${fakeHash}&signature=${fakeSignature}`;
        const result = redactString(`initData=${raw}`);

        expectNoLeak(result, markers, 'additional fields between user and auth_date');
        expect(result === `initData=${REDACTED}`, 'initData not fully redacted').toBe(true);
      });

      it.each([
        [
          'join-request field first',
          `${fields[2]}&chat_instance=fakeChatInstance&${fields[1]}&hash=${fakeHash}&${fields[0]}`,
        ],
        [
          'chat and signature before query_id',
          `${fields[1]}&signature=${fakeSignature}&${fields[0]}&query_id=AAHfakeQueryId`,
        ],
        [
          'receiver between hash and auth_date',
          `hash=${fakeHash}&${fields[0]}&auth_date=1700000000&${fields[1]}&${fields[2]}`,
        ],
      ])('redacts valid parameter order: %s', (label, raw) => {
        const result = redactString(`tgWebAppData=${raw}`);

        expectNoLeak(result, markers, label);
        expect(result === `tgWebAppData=${REDACTED}`, 'reordered initData not fully redacted').toBe(
          true,
        );
      });

      it('keeps unrelated text after additional initData fields', () => {
        const raw =
          `query_id=AAHfakeQueryId&${fields[0]}&${fields[1]}&${fields[2]}` +
          `&hash=${fakeHash}&signature=${fakeSignature}`;
        const result = redactString(`GET /session?initData=${raw}&route=/api/v1/health`);

        expectNoLeak(result, markers, 'additional fields with trailing route');
        expect(
          result === 'GET /session?initData=[REDACTED]&route=/api/v1/health',
          'trailing diagnostic text changed',
        ).toBe(true);
      });
    });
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

  it.each([
    'initData',
    'init_data',
    'init-data',
    'InitData',
    'INITDATA',
    'x-init-data',
    'X-Telegram-Init-Data',
    'telegramInitData',
    'tgWebAppData',
    'TG_WEB_APP_DATA',
  ])('classifies %s as sensitive at any depth', (key) => {
    const marker = 'marker-init-data-value';
    const value = redactValue({
      requestId: 'req_1',
      nested: { headers: { [key]: marker } },
      list: [{ [key]: marker }],
    });

    const serialized = JSON.stringify(value);
    expect(serialized).not.toContain(marker);
    expect(serialized).toContain(REDACTED);
    expect((value as Record<string, unknown>)['requestId']).toBe('req_1');
  });

  it('redacts adjacent authentication-sensitive fields', () => {
    const keys = [
      'accessToken',
      'refreshToken',
      'token',
      'authorization',
      'cookie',
      'otp',
      'otpCode',
      'password',
      'sessionId',
      'sessionSecret',
      'session_key',
      'signingKey',
      'apiKey',
      'api_key',
      'providerCredential',
      'privateKey',
      'jwt',
    ];
    for (const key of keys) {
      const value = redactValue({ [key]: 'marker-secret-value' });
      expect(JSON.stringify(value)).not.toContain('marker-secret-value');
      expect(JSON.stringify(value)).toContain(REDACTED);
    }
  });

  it('keeps useful non-sensitive diagnostic fields', () => {
    const value = redactValue({
      requestId: 'req_1',
      method: 'POST',
      route: '/api/v1/telegram/session',
      status: 401,
      latencyMs: 7,
      code: 'TELEGRAM_INVALID_INIT_DATA',
      initData: 'marker-init-data',
    });

    expect(value).toEqual({
      requestId: 'req_1',
      method: 'POST',
      route: '/api/v1/telegram/session',
      status: 401,
      latencyMs: 7,
      code: 'TELEGRAM_INVALID_INIT_DATA',
      initData: REDACTED,
    });
  });

  it('fails closed when a property getter throws', () => {
    const input: Record<string, unknown> = { requestId: 'req_1' };
    Object.defineProperty(input, 'payload', {
      enumerable: true,
      get() {
        throw new Error('marker-getter-secret');
      },
    });

    let result: unknown;
    expect(() => {
      result = redactValue(input);
    }).not.toThrow();
    expect(result).toBe(REDACTION_FAILED);
    expect(String(result)).not.toContain('marker-getter-secret');
  });

  it('fails closed when object enumeration throws', () => {
    const proxy = new Proxy(
      { requestId: 'req_1', secretLike: 'marker-proxy-secret' },
      {
        ownKeys() {
          throw new Error('enumeration failed');
        },
      },
    );

    let result: unknown;
    expect(() => {
      result = redactValue({ nested: proxy });
    }).not.toThrow();
    expect(result).toEqual({ nested: REDACTION_FAILED });
    expect(JSON.stringify(result)).not.toContain('marker-proxy-secret');
  });

  it('fails closed on a throwing array access', () => {
    const proxy = new Proxy(['marker-array-secret'], {
      get() {
        throw new Error('array access failed');
      },
    });

    let result: unknown;
    expect(() => {
      result = redactValue(proxy);
    }).not.toThrow();
    expect(result).toBe(REDACTION_FAILED);
    expect(String(result)).not.toContain('marker-array-secret');
  });

  it('handles an invalid date without throwing', () => {
    expect(redactValue(new Date(Number.NaN))).toBe('[Invalid Date]');
  });
});
