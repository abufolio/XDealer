import { describe, expect, it } from 'vitest';

import { REDACTED } from '../logging/redaction.js';
import {
  AUDIT_MAX_KEY_LENGTH,
  AUDIT_PAYLOAD_NODE_LIMIT,
  createAuditRedactionBudget,
  redactAuditPayload,
  redactAuditString,
} from './audit.redaction.js';

class SecretBox {
  readonly value = 'class-secret';
}

const STRING_TRUNCATION_SUFFIX = '[TRUNCATED: string limit 2000]';
const GLOBAL_NODE_TRUNCATION = `[TRUNCATED: global node limit ${AUDIT_PAYLOAD_NODE_LIMIT} exceeded]`;
const OBJECT_TRUNCATION_MARKER = `[TRUNCATED: global node limit ${AUDIT_PAYLOAD_NODE_LIMIT} exceeded; remaining object keys omitted]`;
const OBJECT_TRUNCATION_KEY_CANDIDATE = '[TRUNCATED]';
const OVERSIZED_KEY_MARKER = `[REDACTED: key exceeds max length ${AUDIT_MAX_KEY_LENGTH}]`;

function makeKeyedObject(count: number, suffix = ''): Record<string, number> {
  return Object.fromEntries(
    Array.from({ length: count }, (_, index) => [`key${index}${suffix}`, index]),
  );
}

describe('redactAuditPayload', () => {
  it('masks common phone aliases and sensitive aliases in nested objects and arrays', () => {
    const input = {
      contactPhone: '+998 90 123 4567',
      mobilePhone: '+998901234568',
      ownerPhone: '+998901234569',
      billingPhone: '+998901234570',
      pwd: 'pwd-secret',
      passphrase: 'passphrase-secret',
      authHeader: 'raw-auth-token',
      authData: 'raw-auth-data',
      authorizationHeader: 'raw-authorization-header',
      sessionKey: 'session-key-secret',
      jwt: 'raw-jwt-value',
      'api.key': 'api-key-secret',
      'api/key': 'api-slash-key-secret',
      'api key': 'api-space-key-secret',
      apiKeyValue: 'api-key-value-secret',
      privateKeyValue: 'private-key-value-secret',
      'private.key': 'private-key-secret',
      'private:key': 'private-colon-key-secret',
      'session.id': 'session-id-secret',
      'session:id': 'session-colon-id-secret',
      'init.data': 'init-data-secret',
      'init:data': 'init-colon-data-secret',
      passwordValue: 'password-value-secret',
      hashValue: 'hash-value-secret',
      tokenValue: 'token-value-secret',
      secretValue: 'secret-value-secret',
      telNo: '+998901234572',
      contactNumber: '+998901234573',
      list: [{ CONTACT_PHONE: '+998901234571', pwd: 'array-secret', productCode: 'OK-1' }],
      nested: { billing_phone: '90-123-45-67' },
      safe: { productCode: 'ABC-123', shippingAddress: 'Tashkent', amount: 42 },
    };

    const result = redactAuditPayload(input) as Record<string, unknown>;
    const serialized = JSON.stringify(result);

    expect(serialized).not.toContain('pwd-secret');
    expect(serialized).not.toContain('passphrase-secret');
    expect(serialized).not.toContain('raw-auth-token');
    expect(serialized).not.toContain('raw-auth-data');
    expect(serialized).not.toContain('raw-authorization-header');
    expect(serialized).not.toContain('session-key-secret');
    expect(serialized).not.toContain('raw-jwt-value');
    expect(serialized).not.toContain('api-key-secret');
    expect(serialized).not.toContain('api-slash-key-secret');
    expect(serialized).not.toContain('api-space-key-secret');
    expect(serialized).not.toContain('api-key-value-secret');
    expect(serialized).not.toContain('private-key-value-secret');
    expect(serialized).not.toContain('private-key-secret');
    expect(serialized).not.toContain('private-colon-key-secret');
    expect(serialized).not.toContain('session-id-secret');
    expect(serialized).not.toContain('session-colon-id-secret');
    expect(serialized).not.toContain('init-data-secret');
    expect(serialized).not.toContain('init-colon-data-secret');
    expect(serialized).not.toContain('password-value-secret');
    expect(serialized).not.toContain('hash-value-secret');
    expect(serialized).not.toContain('token-value-secret');
    expect(serialized).not.toContain('secret-value-secret');
    expect(serialized).not.toContain('array-secret');
    expect(serialized).not.toContain('+998');

    expect(result).toMatchObject({
      contactPhone: '***4567',
      mobilePhone: '***4568',
      ownerPhone: '***4569',
      billingPhone: '***4570',
      pwd: REDACTED,
      passphrase: REDACTED,
      authHeader: REDACTED,
      authData: REDACTED,
      authorizationHeader: REDACTED,
      sessionKey: REDACTED,
      jwt: REDACTED,
      'api.key': REDACTED,
      'api/key': REDACTED,
      'api key': REDACTED,
      apiKeyValue: REDACTED,
      privateKeyValue: REDACTED,
      'private.key': REDACTED,
      'private:key': REDACTED,
      'session.id': REDACTED,
      'session:id': REDACTED,
      'init.data': REDACTED,
      'init:data': REDACTED,
      passwordValue: REDACTED,
      hashValue: REDACTED,
      tokenValue: REDACTED,
      secretValue: REDACTED,
      telNo: '***4572',
      contactNumber: '***4573',
      list: [{ CONTACT_PHONE: '***4571', pwd: REDACTED, productCode: 'OK-1' }],
      nested: { billing_phone: '***4567' },
      safe: { productCode: 'ABC-123', shippingAddress: 'Tashkent', amount: 42 },
    });
  });

  it('does not over-redact unrelated business fields', () => {
    const input = {
      shippingAddress: 'Tashkent',
      productCode: 'ABC-123',
      orderNote: 'visible text',
      amount: 42,
      microphoneName: 'Conference Mic',
      stirring: 'true',
      stirringNote: 'mix slowly',
      hashrate: '42',
      hashtag: '#sale',
      emailTemplate: 'welcome',
    };

    expect(redactAuditPayload(input)).toEqual(input);
  });

  it('does not over-redact negative cases in free text', () => {
    const safe =
      'microphoneName: Conference Mic stirring: true hashrate: 42 hashtag: #sale emailTemplate: welcome';
    expect(redactAuditString(safe)).toBe(safe);
  });

  it.each([
    ['api/key', 'structured slash key secret'],
    ['session:id', 'structured colon session secret'],
    ['private:key', 'structured colon private key secret'],
    ['init:data', 'structured colon init data secret'],
    ['authorizationHeader', 'structured authorization header secret'],
    ['apiKeyValue', 'structured api key value secret'],
    ['passwordValue', 'structured password value secret'],
    ['hashValue', 'structured hash value secret'],
    ['tokenValue', 'structured token value secret'],
    ['api key', 'structured space key secret'],
  ] as const)('redacts structured %s key', (key, value) => {
    const result = redactAuditPayload({ [key]: value }) as Record<string, unknown>;
    expect(result[key]).toBe(REDACTED);
    expect(JSON.stringify(result)).not.toContain(value);
  });

  it.each([
    ['api/key: free-slash-secret', 'free-slash-secret'],
    ['session:id: free-session-secret', 'free-session-secret'],
    ['private:key: free-private-secret', 'free-private-secret'],
    ['init:data: free-init-secret', 'free-init-secret'],
    ['authorizationHeader: free-auth-header-secret', 'free-auth-header-secret'],
    ['apiKeyValue: free-api-key-value-secret', 'free-api-key-value-secret'],
    ['passwordValue: free-password-value-secret', 'free-password-value-secret'],
    ['hashValue: free-hash-value-secret', 'free-hash-value-secret'],
    ['tokenValue: free-token-value-secret', 'free-token-value-secret'],
  ] as const)('redacts free-text %s', (source, secret) => {
    const result = redactAuditString(source);
    expect(result).not.toContain(secret);
    expect(result).toContain(REDACTED);
  });

  it('does not mutate caller-owned objects or arrays', () => {
    const input = Object.freeze({
      phone: '+998901234567',
      nested: Object.freeze({ tokenHash: 'b'.repeat(64) }),
      list: Object.freeze([Object.freeze({ pwd: 'secret' })]),
    });

    expect(() => redactAuditPayload(input)).not.toThrow();
    expect(input.phone).toBe('+998901234567');
    expect(input.nested.tokenHash).toBe('b'.repeat(64));
    expect(input.list[0]?.pwd).toBe('secret');
  });

  it('masks E.164 and separated local phone numbers and keeps dates and business IDs', () => {
    const result = redactAuditString(
      'Call +998 90 123 4567 or +998901234568 or 90-123-45-67 on 2026-12-20',
    );

    expect(result).not.toContain('+998');
    expect(result).not.toContain('123-45-67');
    expect(result).not.toContain('901234568');
    expect(result).toContain('***4567');
    expect(result).toContain('***4568');
    expect(result).toContain('2026-12-20');

    const safe = 'Order ORD-123456789 on 2026-12-20 id 901234567 amount 123456789';
    expect(redactAuditString(safe)).toBe(safe);
  });

  it('handles colon-style, URL-encoded and Unicode values without changing original spelling', () => {
    const result = redactAuditString(
      'token: marker-colon password: marker-colon2 Authorization: raw-token ' +
        'password%3Dmarker-url token%3Amarker-url2',
    );

    expect(result).not.toContain('marker-colon');
    expect(result).not.toContain('marker-colon2');
    expect(result).not.toContain('raw-token');
    expect(result).not.toContain('marker-url');
    expect(result).not.toContain('marker-url2');

    const unicodeKey = redactAuditPayload({ 'ｐａｓｓｗｏｒｄ': 'unicode-secret' });
    expect(JSON.stringify(unicodeKey)).not.toContain('unicode-secret');

    const unicodeValue = redactAuditString('ｔｏｋｅｎ：marker-unicode');
    expect(unicodeValue).toBe(`ｔｏｋｅｎ：${REDACTED}`);

    const ordinaryText = 'ﬁle café — ＡＢＣ';
    expect(redactAuditString(ordinaryText)).toBe(ordinaryText);
  });

  it('uses NFKC matching for composed and decomposed text and preserves original text', () => {
    const composed = 'é';
    const decomposed = 'e\u0301';
    expect(redactAuditString(`café ${composed}`)).toBe(`café ${composed}`);
    expect(redactAuditString(`cafe\u0301 ${decomposed}`)).toBe(`cafe\u0301 ${decomposed}`);

    expect(redactAuditString(`${composed} token: composed-secret`)).toBe(
      `${composed} token: ${REDACTED}`,
    );
    expect(redactAuditString(`${decomposed} token: decomposed-secret`)).toBe(
      `${decomposed} token: ${REDACTED}`,
    );
    expect(redactAuditString('password: cafe\u0301-secret')).toBe(
      `password: ${REDACTED}`,
    );
  });

  it.each([
    ['JSON-style double-quoted key and value', '{"password":"hunter2"}', ['hunter2']],
    ['colon-style double-quoted value', 'token: "secret-value"', ['secret-value']],
    ["colon-style single-quoted value", "token: 'secret-value'", ['secret-value']],
    ['multi-word passphrase', 'password: my long passphrase', ['my long passphrase']],
    ['single-quoted multi-word passphrase', "passphrase: 'my long passphrase'", ['my long passphrase']],
    ['mixed case and whitespace', 'ToKeN  :   "mixed-secret"', ['mixed-secret']],
    ['assignment-style', 'password=assignment-secret&user=visible', ['assignment-secret']],
  ] as const)('redacts %s secrets', (_name, source, secrets) => {
    const result = redactAuditString(source);
    for (const secret of secrets) {
      expect(result).not.toContain(secret);
    }
    expect(result).toContain(REDACTED);
  });

  it('redacts multiple adjacent secret fields and preserves adjacent business fields', () => {
    const result = redactAuditString(
      'token: "alpha-secret", password: beta-secret; next: visible ' +
        'note: password: my long passphrase user: ali',
    );

    expect(result).not.toContain('alpha-secret');
    expect(result).not.toContain('beta-secret');
    expect(result).not.toContain('my long passphrase');
    expect(result).toContain('next: visible');
    expect(result).toContain('user: ali');

    const jsonResult = redactAuditString('{"password":"hunter2","user":"ali"}');
    expect(jsonResult).toBe('{"password":"[REDACTED]","user":"ali"}');
  });

  it('keeps supported JSON-compatible values and redacts Error.name', () => {
    const error = new Error('safe message');
    error.name = 'password=name-secret';

    const result = redactAuditPayload({
      date: new Date('2026-12-20T00:00:00.000Z'),
      error,
      big: 10n,
      fn: () => undefined,
      sym: Symbol('x'),
      nil: null,
      text: 'safe',
    }) as Record<string, unknown>;

    expect(result['date']).toBe('2026-12-20T00:00:00.000Z');
    expect(result['error']).toEqual({
      name: 'password=[REDACTED]',
      message: 'safe message',
    });
    expect(result['big']).toBe('10');
    expect(result['fn']).toBe('[function]');
    expect(result['sym']).toBe('[symbol]');
    expect(result['nil']).toBeNull();
    expect(result['text']).toBe('safe');
  });

  it('rejects non-finite numbers', () => {
    expect(() => redactAuditPayload({ value: Number.NaN })).toThrow(
      'Unsupported audit payload number: NaN.',
    );
    expect(() => redactAuditPayload({ value: Number.POSITIVE_INFINITY })).toThrow(
      'Unsupported audit payload number: Infinity.',
    );
    expect(() => redactAuditPayload({ value: Number.NEGATIVE_INFINITY })).toThrow(
      'Unsupported audit payload number: -Infinity.',
    );
  });

  it('replaces unsupported values under sensitive keys without traversal', () => {
    expect(redactAuditPayload({ password: new Map([['x', 'y']]) })).toEqual({
      password: REDACTED,
    });
    expect(redactAuditPayload({ contactPhone: new Map([['x', 'y']]) })).toEqual({
      contactPhone: REDACTED,
    });
  });

  it('replaces unsupported values beyond the depth limit with a marker', () => {
    let deep: unknown = new Map([['x', 'y']]);
    for (let index = 0; index < 9; index += 1) {
      deep = { child: deep };
    }
    expect(() => redactAuditPayload(deep)).not.toThrow();
    expect(JSON.stringify(redactAuditPayload(deep))).toContain(
      '[TRUNCATED: max depth 8 exceeded]',
    );
  });

  it('normalizes undefined values to JSON-safe values', () => {
    const input = {
      list: [1, undefined, [undefined, { keep: 1, drop: undefined }]],
      object: { keep: 'visible', drop: undefined },
    };
    const result = redactAuditPayload(input);

    expect(result).toEqual({
      list: [1, null, [null, { keep: 1 }]],
      object: { keep: 'visible' },
    });
    expect(JSON.stringify(result)).not.toContain('undefined');
  });

  it('marks circular objects and arrays explicitly and keeps circular arrays bounded', () => {
    const object: Record<string, unknown> = { name: 'root' };
    object['self'] = object;
    const objectResult = redactAuditPayload(object) as Record<string, unknown>;
    expect(objectResult['self']).toBe('[Circular]');

    const mixedArray: unknown[] = [];
    const mixedObject: Record<string, unknown> = { list: mixedArray };
    mixedArray.push(mixedObject);
    const mixedResult = redactAuditPayload(mixedObject) as Record<string, unknown>;
    expect(mixedResult['list']).toEqual(['[Circular]']);

    const array: unknown[] = [];
    array.push(...Array.from({ length: 100 }, () => array));
    const arrayResult = redactAuditPayload(array) as unknown[];
    expect(arrayResult).toEqual(Array.from({ length: 100 }, () => '[Circular]'));
    expect(JSON.stringify(arrayResult).length).toBeLessThan(2000);
  });

  it('handles repeated shared references without repeating redaction or expanding output', () => {
    const sharedArray = [1, 2, 3];
    const sharedObject = { token: 'shared-secret', safe: 'ok' };
    const result = redactAuditPayload([
      sharedArray,
      [sharedArray, sharedArray],
      sharedObject,
      sharedObject,
    ]);

    expect(result).toEqual([
      [1, 2, 3],
      ['[Shared reference]', '[Shared reference]'],
      { token: REDACTED, safe: 'ok' },
      '[Shared reference]',
    ]);
    expect(JSON.stringify(result)).not.toContain('shared-secret');
  });

  it('allows exactly 1000 nodes and marks the 1001st node', () => {
    const exactInput = makeKeyedObject(AUDIT_PAYLOAD_NODE_LIMIT - 1);
    const exactResult = redactAuditPayload(exactInput) as Record<string, unknown>;
    expect(exactResult).toEqual(exactInput);
    expect(exactResult[OBJECT_TRUNCATION_KEY_CANDIDATE]).toBeUndefined();

    const overInput = makeKeyedObject(AUDIT_PAYLOAD_NODE_LIMIT);
    const overResult = redactAuditPayload(overInput) as Record<string, unknown>;
    expect(Object.keys(overResult)).toHaveLength(AUDIT_PAYLOAD_NODE_LIMIT);
    expect(overResult['key998']).toBe(998);
    expect(overResult['key999']).toBeUndefined();
    expect(overResult[OBJECT_TRUNCATION_KEY_CANDIDATE]).toBe(OBJECT_TRUNCATION_MARKER);
  });

  it('bounds output for an object with 100,000 keys', () => {
    const input = makeKeyedObject(100_000);
    const result = redactAuditPayload(input) as Record<string, unknown>;

    expect(Object.keys(result)).toHaveLength(AUDIT_PAYLOAD_NODE_LIMIT);
    expect(result[OBJECT_TRUNCATION_KEY_CANDIDATE]).toBe(OBJECT_TRUNCATION_MARKER);
    expect(result['key99999']).toBeUndefined();
    expect(JSON.stringify(result).length).toBeLessThan(20_000);
  });

  it('counts sensitive-key entries against the global budget', () => {
    const input = Object.fromEntries(
      Array.from({ length: 5000 }, (_, index) => [`field${index}password`, 'secret']),
    );
    const result = redactAuditPayload(input) as Record<string, unknown>;

    expect(Object.keys(result)).toHaveLength(AUDIT_PAYLOAD_NODE_LIMIT);
    expect(Object.values(result).filter((value) => value === REDACTED)).toHaveLength(
      AUDIT_PAYLOAD_NODE_LIMIT - 1,
    );
    expect(result[OBJECT_TRUNCATION_KEY_CANDIDATE]).toBe(OBJECT_TRUNCATION_MARKER);
    expect(JSON.stringify(result)).not.toContain('"secret"');
  });

  it('bounds nested wide objects', () => {
    const input = {
      left: makeKeyedObject(5000),
      right: makeKeyedObject(5000),
    };
    const result = redactAuditPayload(input) as Record<string, unknown>;

    expect(Object.keys(result).length).toBeLessThanOrEqual(3);
    expect(JSON.stringify(result).length).toBeLessThan(30_000);
    expect(JSON.stringify(result)).toContain('global node limit 1000 exceeded');
  });

  it('shares one budget across two payload calls', () => {
    const budget = createAuditRedactionBudget();
    const before = makeKeyedObject(AUDIT_PAYLOAD_NODE_LIMIT - 1);
    const first = redactAuditPayload(before, budget) as Record<string, unknown>;
    expect(Object.keys(first)).toHaveLength(AUDIT_PAYLOAD_NODE_LIMIT - 1);
    expect(first[OBJECT_TRUNCATION_KEY_CANDIDATE]).toBeUndefined();

    const second = redactAuditPayload({ visible: true }, budget);
    expect(second).toBe(GLOBAL_NODE_TRUNCATION);
  });

  it('reports dropped array items explicitly', () => {
    const input = Array.from({ length: 103 }, (_, index) => index);
    const result = redactAuditPayload(input) as unknown[];

    expect(result).toHaveLength(101);
    expect(result.slice(0, 100)).toEqual(Array.from({ length: 100 }, (_, index) => index));
    expect(result[100]).toBe('[TRUNCATED: 3 array items omitted]');
  });

  it('marks depth and string limits consistently', () => {
    let deep: unknown = 'leaf';
    for (let index = 0; index < 12; index += 1) {
      deep = { child: deep };
    }
    expect(JSON.stringify(redactAuditPayload(deep))).toContain(
      '[TRUNCATED: max depth 8 exceeded]',
    );

    const long = 'x'.repeat(2500);
    const result = redactAuditString(long);
    expect(result.endsWith(STRING_TRUNCATION_SUFFIX)).toBe(true);
    expect(result.slice(0, 2000)).toBe('x'.repeat(2000));
    expect(result).toHaveLength(2000 + STRING_TRUNCATION_SUFFIX.length);

    expect(redactAuditString('a'.repeat(64))).toBe(REDACTED);
  });

  it.each([1001, 1500, 2000])(
    'does not truncate %i emoji',
    (count) => {
      const input = '😀'.repeat(count);
      const result = redactAuditString(input);
      expect(result).toBe(input);
      expect(result).not.toContain('[TRUNCATED');
    },
  );

  it('truncates 2001 emoji at 2000 code points without splitting surrogate pairs', () => {
    const result = redactAuditString('😀'.repeat(2001));
    expect(result.endsWith(STRING_TRUNCATION_SUFFIX)).toBe(true);
    const prefix = result.slice(0, -STRING_TRUNCATION_SUFFIX.length);
    expect(prefix).toBe('😀'.repeat(2000));
  });

  it('handles combining characters at exact and over boundaries', () => {
    const exact = 'e\u0301'.repeat(1000);
    expect(redactAuditString(exact)).toBe(exact);

    const over = `${exact}x`;
    const result = redactAuditString(over);
    expect(result.endsWith(STRING_TRUNCATION_SUFFIX)).toBe(true);
    expect(result.slice(0, -STRING_TRUNCATION_SUFFIX.length)).toBe(exact);
  });

  it('bounds very large strings before normalization and keeps boundary secrets unreadable', () => {
    const large = 'z'.repeat(1_000_000);
    const largeResult = redactAuditString(large);
    expect(largeResult).toHaveLength(2000 + STRING_TRUNCATION_SUFFIX.length);
    expect(largeResult.endsWith(STRING_TRUNCATION_SUFFIX)).toBe(true);

    const crossing = `${'a'.repeat(1950)}password=${'SuperSecretValue'.repeat(100)}`;
    const crossingResult = redactAuditString(crossing);
    expect(crossingResult).not.toContain('SuperSecretValue');
    expect(crossingResult).not.toContain('SuperSecret');
    expect(crossingResult).toContain(REDACTED);
    expect(crossingResult.endsWith(STRING_TRUNCATION_SUFFIX)).toBe(true);
    expect(crossingResult.length).toBeLessThan(2100);

    const quotedCrossing = `${'a'.repeat(1940)}password: "part-one,${'SecretTail'.repeat(100)}`;
    const quotedCrossingResult = redactAuditString(quotedCrossing);
    expect(quotedCrossingResult).not.toContain('part-one');
    expect(quotedCrossingResult).not.toContain('SecretTail');
    expect(quotedCrossingResult).toContain(REDACTED);
    expect(quotedCrossingResult.endsWith(STRING_TRUNCATION_SUFFIX)).toBe(true);
  });

  it.each([
    ['Buffer', () => Buffer.from([1, 2, 3])],
    ['Uint8Array', () => new Uint8Array([1, 2, 3])],
    ['Uint16Array', () => new Uint16Array([1, 2, 3])],
    ['ArrayBuffer', () => new ArrayBuffer(8)],
    ['DataView', () => new DataView(new ArrayBuffer(8))],
    ['Map', () => new Map([['password', 'secret']])],
    ['Set', () => new Set(['secret'])],
    ['RegExp', () => /secret/],
    ['boxed Number', () => new Number(1)],
    ['boxed String', () => new String('secret')],
    ['boxed Boolean', () => new Boolean(true)],
    ['class instance', () => new SecretBox()],
  ] as const)('rejects unsupported %s values', (_name, factory) => {
    expect(() => redactAuditPayload({ nested: [factory()] })).toThrow(
      /Unsupported audit payload value type:/,
    );
  });

  it('replaces a 1,000,000-character property name with a bounded marker and redacts its value', () => {
    const key = 'k'.repeat(1_000_000);
    const result = redactAuditPayload({ [key]: 'huge-key-secret' }) as Record<string, unknown>;
    const serialized = JSON.stringify(result);

    expect(Object.keys(result)).toEqual([OVERSIZED_KEY_MARKER]);
    expect(result[OVERSIZED_KEY_MARKER]).toBe(REDACTED);
    expect(serialized).not.toContain(key);
    expect(serialized).not.toContain('huge-key-secret');
    expect(serialized.length).toBeLessThan(200);
  });

  it('bounds output for 999 property names of 10,000 characters each', () => {
    const longSuffix = 'x'.repeat(10_000);
    const input = Object.fromEntries(
      Array.from({ length: 999 }, (_, index) => [
        `key${index}_${longSuffix}`,
        `secret-${index}`,
      ]),
    );
    const result = redactAuditPayload(input) as Record<string, unknown>;
    const serialized = JSON.stringify(result);

    expect(Object.keys(result)).toHaveLength(999);
    expect(Object.values(result).every((value) => value === REDACTED)).toBe(true);
    expect(serialized).not.toContain(longSuffix);
    expect(serialized).not.toContain('secret-');
    expect(serialized.length).toBeLessThan(100_000);
  });

  it('replaces a 1,000,000-character key ending in password without leaking key or value', () => {
    const key = `${'q'.repeat(1_000_000)}password`;
    const result = redactAuditPayload({
      [key]: 'password-suffix-secret',
    }) as Record<string, unknown>;
    const serialized = JSON.stringify(result);

    expect(Object.keys(result)).toEqual([OVERSIZED_KEY_MARKER]);
    expect(result[OVERSIZED_KEY_MARKER]).toBe(REDACTED);
    expect(serialized).not.toContain('q'.repeat(200));
    expect(serialized).not.toContain('password');
    expect(serialized).not.toContain('password-suffix-secret');
  });

  it.each(['token', 'apiKey', 'authorization'])(
    'replaces a huge key containing the %s alias and redacts its value',
    (alias) => {
      const key = `${'a'.repeat(1_000_000)}${alias}`;
      const result = redactAuditPayload({ [key]: 'alias-secret' }) as Record<string, unknown>;
      const serialized = JSON.stringify(result);

      expect(Object.keys(result)).toEqual([OVERSIZED_KEY_MARKER]);
      expect(result[OVERSIZED_KEY_MARKER]).toBe(REDACTED);
      expect(serialized).not.toContain('a'.repeat(200));
      expect(serialized).not.toContain(alias);
      expect(serialized).not.toContain('alias-secret');
    },
  );

  it('replaces long Unicode compatibility-character keys without normalizing huge names', () => {
    const key = 'ｐ'.repeat(200);
    const result = redactAuditPayload({
      [key]: 'compat-huge-secret',
    }) as Record<string, unknown>;
    const serialized = JSON.stringify(result);

    expect(Object.keys(result)).toEqual([OVERSIZED_KEY_MARKER]);
    expect(result[OVERSIZED_KEY_MARKER]).toBe(REDACTED);
    expect(serialized).not.toContain(key);
    expect(serialized).not.toContain('compat-huge-secret');

    const withinLimitKey = `${'ｐ'.repeat(120)}password`;
    expect([...withinLimitKey]).toHaveLength(AUDIT_MAX_KEY_LENGTH);
    const within = redactAuditPayload({
      [withinLimitKey]: 'compat-secret',
    }) as Record<string, unknown>;
    expect(within[withinLimitKey]).toBe(REDACTED);
    expect(JSON.stringify(within)).not.toContain('compat-secret');
  });

  it('applies the key limit at every nesting level', () => {
    const oversized = 'd'.repeat(10_000);
    let input: unknown = { [oversized]: 'deep-huge-key-secret' };
    for (let level = 0; level < 5; level += 1) {
      input = { [`level${level}`]: input };
    }
    const result = redactAuditPayload(input) as Record<string, unknown>;
    const serialized = JSON.stringify(result);

    expect(serialized).not.toContain(oversized);
    expect(serialized).not.toContain('deep-huge-key-secret');
    expect(serialized).toContain(OVERSIZED_KEY_MARKER);
    expect(serialized).toContain(REDACTED);
  });

  it('keeps every oversized-key marker and preserves colliding safe properties', () => {
    const oversizedOne = 'a'.repeat(200);
    const oversizedTwo = 'b'.repeat(200);
    const result = redactAuditPayload({
      [OVERSIZED_KEY_MARKER]: 'safe-original',
      [oversizedOne]: 'secret-one',
      [oversizedTwo]: 'secret-two',
    }) as Record<string, unknown>;
    const serialized = JSON.stringify(result);

    expect(result[OVERSIZED_KEY_MARKER]).toBe('safe-original');
    expect(result[`${OVERSIZED_KEY_MARKER}#1`]).toBe(REDACTED);
    expect(result[`${OVERSIZED_KEY_MARKER}#2`]).toBe(REDACTED);
    expect(serialized).not.toContain(oversizedOne);
    expect(serialized).not.toContain(oversizedTwo);
    expect(serialized).not.toContain('secret-one');
    expect(serialized).not.toContain('secret-two');
    expect(serialized).toContain('safe-original');

    const reversed = redactAuditPayload({
      [oversizedOne]: 'secret-one',
      [OVERSIZED_KEY_MARKER]: 'safe-original',
      [oversizedTwo]: 'secret-two',
    }) as Record<string, unknown>;
    expect(reversed[OVERSIZED_KEY_MARKER]).toBe(REDACTED);
    expect(reversed[`${OVERSIZED_KEY_MARKER}#1`]).toBe('safe-original');
    expect(reversed[`${OVERSIZED_KEY_MARKER}#2`]).toBe(REDACTED);
  });

  it('counts oversized-key entries against the shared 1000-node budget', () => {
    const input = Object.fromEntries(
      Array.from({ length: 1500 }, (_, index) => [
        `e${index}_${'z'.repeat(200)}`,
        'hidden-value',
      ]),
    );
    const result = redactAuditPayload(input) as Record<string, unknown>;
    const keys = Object.keys(result);
    const serialized = JSON.stringify(result);

    expect(keys).toHaveLength(AUDIT_PAYLOAD_NODE_LIMIT);
    expect(keys.filter((key) => key === OBJECT_TRUNCATION_KEY_CANDIDATE)).toHaveLength(1);
    expect(keys.filter((key) => result[key] === REDACTED)).toHaveLength(
      AUDIT_PAYLOAD_NODE_LIMIT - 1,
    );
    expect(serialized).not.toContain('hidden-value');
    expect(serialized).not.toContain('z'.repeat(50));
    expect(serialized.length).toBeLessThan(100_000);
  });

  it('redacts secrets and PII inside property names and conservatively redacts their values', () => {
    const input = {
      'password=hunter2': 'value-secret-one',
      'token: raw-secret': 'value-secret-two',
      'user@example.com': 'value-secret-three',
      'other@example.com': 'value-secret-four',
      'Authorization: raw-token': 'value-secret-five',
      '+998 90 123 4567': 'value-secret-six',
      safeKey: 'safe-value',
    };
    const result = redactAuditPayload(input) as Record<string, unknown>;
    const serialized = JSON.stringify(result);

    for (const leaked of [
      'hunter2',
      'raw-secret',
      'user@example.com',
      'other@example.com',
      'raw-token',
      '123 4567',
      'value-secret-one',
      'value-secret-two',
      'value-secret-three',
      'value-secret-four',
      'value-secret-five',
      'value-secret-six',
    ]) {
      expect(serialized).not.toContain(leaked);
    }
    expect(result['password=[REDACTED]']).toBe(REDACTED);
    expect(result['token: [REDACTED]']).toBe(REDACTED);
    expect(result['[REDACTED]']).toBe(REDACTED);
    expect(result['[REDACTED]#1']).toBe(REDACTED);
    expect(result['Authorization: [REDACTED]']).toBe(REDACTED);
    expect(result['***4567']).toBe(REDACTED);
    expect(result['safeKey']).toBe('safe-value');
    expect(serialized).toContain('safe-value');
  });

  it('preserves __proto__ as an own data property without changing Object.prototype', () => {
    const parsed = JSON.parse(
      '{"__proto__":{"polluted":"yes"},"safe":1}',
    ) as Record<string, unknown>;
    const result = redactAuditPayload(parsed) as Record<string, unknown>;

    expect(Object.prototype.hasOwnProperty.call(result, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect((Object.prototype as { polluted?: unknown }).polluted).toBeUndefined();
    expect(result['safe']).toBe(1);
    expect(JSON.stringify(result)).toContain('"__proto__"');
    expect(JSON.stringify(result)).toContain('"polluted":"yes"');

    const stringParsed = JSON.parse('{"__proto__":"keep-me"}') as Record<string, unknown>;
    const stringResult = redactAuditPayload(stringParsed) as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(stringResult, '__proto__')).toBe(true);
    expect(stringResult['__proto__']).toBe('keep-me');
    expect(Object.getPrototypeOf(stringResult)).toBe(Object.prototype);
  });

  it('does not overwrite a preserved [TRUNCATED] property when adding the object marker', () => {
    const input: Record<string, unknown> = { [OBJECT_TRUNCATION_KEY_CANDIDATE]: 7 };
    for (let index = 0; index < 1000; index += 1) {
      input[`k${index}`] = index;
    }
    const result = redactAuditPayload(input) as Record<string, unknown>;

    expect(result[OBJECT_TRUNCATION_KEY_CANDIDATE]).toBe(7);
    expect(result[`${OBJECT_TRUNCATION_KEY_CANDIDATE}#1`]).toBe(OBJECT_TRUNCATION_MARKER);
  });

  it('preserves own constructor and prototype keys without changing prototypes', () => {
    const parsed = JSON.parse(
      '{"constructor":"ctor-value","prototype":"proto-value","__proto__":{"polluted":"no"},"safe":1}',
    ) as Record<string, unknown>;
    const result = redactAuditPayload(parsed) as Record<string, unknown>;

    expect(Object.prototype.hasOwnProperty.call(result, 'constructor')).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(result, 'prototype')).toBe(true);
    expect(result['constructor']).toBe('ctor-value');
    expect(result['prototype']).toBe('proto-value');
    expect(Object.prototype.hasOwnProperty.call(result, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect((Object.prototype as { polluted?: unknown }).polluted).toBeUndefined();
    expect(({} as { constructor?: unknown }).constructor).toBe(Object);
    expect(result['safe']).toBe(1);
  });

  it('handles a cyclic object with an oversized key and an own __proto__ key', () => {
    const oversized = 'x'.repeat(300);
    const input: Record<string, unknown> = { safe: 'visible' };
    Object.defineProperty(input, '__proto__', {
      value: input,
      enumerable: true,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(input, oversized, {
      value: 'cyclic-oversized-secret',
      enumerable: true,
      writable: true,
      configurable: true,
    });
    input['self'] = input;

    const result = redactAuditPayload(input) as Record<string, unknown>;
    const serialized = JSON.stringify(result);

    expect(Object.prototype.hasOwnProperty.call(result, '__proto__')).toBe(true);
    expect(result['__proto__']).toBe('[Circular]');
    expect(result['self']).toBe('[Circular]');
    expect(result[OVERSIZED_KEY_MARKER]).toBe(REDACTED);
    expect(result['safe']).toBe('visible');
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect(serialized).not.toContain(oversized);
    expect(serialized).not.toContain('cyclic-oversized-secret');
  });

  it('applies exact string length boundaries around 2000 and the 2256-code-point input prefix', () => {
    const at1999 = 'z'.repeat(1999);
    const at2000 = 'z'.repeat(2000);
    const at2001 = 'z'.repeat(2001);
    expect(redactAuditString(at1999)).toBe(at1999);
    expect(redactAuditString(at2000)).toBe(at2000);
    expect(redactAuditString(at2001)).toBe(`${'z'.repeat(2000)}${STRING_TRUNCATION_SUFFIX}`);

    for (const length of [2255, 2256, 2257] as const) {
      const input = 'w'.repeat(length);
      const result = redactAuditString(input);
      expect(result).toBe(`${'w'.repeat(2000)}${STRING_TRUNCATION_SUFFIX}`);
    }

    for (const length of [2255, 2256, 2257] as const) {
      const tail = 'password=BoundarySecretValue';
      const input = `${'w'.repeat(length)}${tail}`;
      const result = redactAuditString(input);
      expect(result).not.toContain('BoundarySecretValue');
      expect(result).not.toContain('password');
      expect(result.endsWith(STRING_TRUNCATION_SUFFIX)).toBe(true);
    }

    const emojiBoundary = '😀'.repeat(2256);
    const emojiResult = redactAuditString(emojiBoundary);
    expect(emojiResult).toBe(`${'😀'.repeat(2000)}${STRING_TRUNCATION_SUFFIX}`);
  });

  it('handles 100,000 oversized keys within the shared node budget', () => {
    const input: Record<string, string> = {};
    for (let index = 0; index < 100_000; index += 1) {
      input[`k${String(index).padStart(6, '0')}${'q'.repeat(130)}`] = `value-${index}`;
    }

    const result = redactAuditPayload(input) as Record<string, unknown>;
    const keys = Object.keys(result);
    const serialized = JSON.stringify(result);

    expect(keys).toHaveLength(AUDIT_PAYLOAD_NODE_LIMIT);
    expect(keys).toContain(OBJECT_TRUNCATION_KEY_CANDIDATE);
    expect(result[OBJECT_TRUNCATION_KEY_CANDIDATE]).toBe(OBJECT_TRUNCATION_MARKER);
    expect(keys.filter((key) => key === OBJECT_TRUNCATION_KEY_CANDIDATE)).toHaveLength(1);
    expect(keys.filter((key) => result[key] === REDACTED)).toHaveLength(
      AUDIT_PAYLOAD_NODE_LIMIT - 1,
    );
    expect(serialized).not.toContain('value-');
    expect(serialized).not.toContain('q'.repeat(50));
  });
});
