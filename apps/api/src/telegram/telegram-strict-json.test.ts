import { describe, expect, it } from 'vitest';

import {
  TELEGRAM_STRICT_JSON_MAX_DEPTH,
  TELEGRAM_STRICT_JSON_MAX_NODES,
  decodeTelegramStrictJson,
  isExactIntegerToken,
} from './telegram-strict-json.js';

function bytes(value: string): Uint8Array {
  return Buffer.from(value, 'utf8');
}

function padToBytes(value: string, size: number): Uint8Array {
  const base = Buffer.from(value, 'utf8');
  if (base.byteLength > size) {
    throw new Error('fixture is larger than target size');
  }
  return Buffer.concat([base, Buffer.alloc(size - base.byteLength, 0x20)]);
}

describe('decodeTelegramStrictJson', () => {
  it('decodes a valid Telegram update object and nested objects and arrays', () => {
    const input = {
      update_id: 123456,
      message: {
        message_id: 7,
        from: { id: 42, is_bot: false, first_name: 'Ali' },
        chat: { id: 42, type: 'private' },
        text: '/start',
        entities: [{ type: 'bot_command', offset: 0, length: 6 }],
        metadata: null,
      },
    };
    const result = decodeTelegramStrictJson(bytes(JSON.stringify(input)));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual(input);
      expect(Object.getPrototypeOf(result.value)).toBeNull();
      expect(Object.getPrototypeOf(result.value.message)).toBeNull();
    }
  });

  it('accepts multilingual Uzbek and Russian text and valid surrogate pairs', () => {
    const input = {
      update_id: 1,
      message: {
        from: { id: 1 },
        chat: { id: 1, type: 'private' },
        text: 'Salom, Ўзбекистон! Привет, мир! 😀',
      },
    };
    const result = decodeTelegramStrictJson(bytes(JSON.stringify(input)));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect((result.value.message as Record<string, unknown>).text).toBe(
        'Salom, Ўзбекистон! Привет, мир! 😀',
      );
    }
    const escapedPair = decodeTelegramStrictJson(bytes('{"emoji":"\\uD83D\\uDE00"}'));
    expect(escapedPair.ok && escapedPair.value.emoji).toBe('😀');
  });

  it('rejects invalid UTF-8 and truncated UTF-8 sequences', () => {
    expect(decodeTelegramStrictJson(Uint8Array.from([0x7b, 0xff, 0x7d]))).toEqual({
      ok: false,
      reason: 'invalid_utf8',
    });
    expect(decodeTelegramStrictJson(Uint8Array.from([0x7b, 0x22, 0x61, 0x22, 0x3a, 0x22, 0xe2, 0x82]))).toEqual({
      ok: false,
      reason: 'invalid_utf8',
    });
    expect(decodeTelegramStrictJson(Uint8Array.from([0x22, 0xc3, 0x28, 0x22]))).toEqual({
      ok: false,
      reason: 'invalid_utf8',
    });
  });

  it('rejects malformed JSON and does not expose raw body text in failures', () => {
    for (const bad of ['', ' ', '{', '{"a":}', '{"a":1,}', '[,]', '{"a" 1}', 'tru', 'nul']) {
      const result = decodeTelegramStrictJson(bytes(bad));
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe('malformed_json');
      }
    }
    const marker = 'RAW-BODY-MARKER-12345';
    const result = decodeTelegramStrictJson(bytes(`{"message":"${marker}"`));
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain(marker);
  });

  it('rejects trailing non-whitespace data', () => {
    expect(decodeTelegramStrictJson(bytes('{"a":1}{"b":2}'))).toMatchObject({
      ok: false,
      reason: 'trailing_data',
    });
    expect(decodeTelegramStrictJson(bytes('{"a":1} true'))).toMatchObject({
      ok: false,
      reason: 'trailing_data',
    });
    expect(decodeTelegramStrictJson(bytes('{"a":1}\u000b'))).toEqual({
      ok: false,
      reason: 'trailing_data',
    });
  });

  it('rejects duplicate keys at root and nested levels', () => {
    expect(decodeTelegramStrictJson(bytes('{"a":1,"a":2}'))).toEqual({
      ok: false,
      reason: 'duplicate_key',
    });
    expect(decodeTelegramStrictJson(bytes('{"outer":{"a":1,"a":2}}'))).toEqual({
      ok: false,
      reason: 'duplicate_key',
    });
    expect(decodeTelegramStrictJson(bytes('[{"a":1,"a":2}]'))).toEqual({
      ok: false,
      reason: 'duplicate_key',
    });
  });

  it('detects escaped-equivalent duplicate keys and escaped quote duplicate keys', () => {
    expect(decodeTelegramStrictJson(bytes('{"a":1,"\\u0061":2}'))).toEqual({
      ok: false,
      reason: 'duplicate_key',
    });
    expect(decodeTelegramStrictJson(bytes('{"nested":{"\\u0061":1,"a":2}}'))).toEqual({
      ok: false,
      reason: 'duplicate_key',
    });
    expect(decodeTelegramStrictJson(bytes('{"a\\"b":1,"a\\"b":2}'))).toEqual({
      ok: false,
      reason: 'duplicate_key',
    });
    expect(decodeTelegramStrictJson(bytes('{"\\u00e9":1,"é":2}'))).toEqual({
      ok: false,
      reason: 'duplicate_key',
    });
  });

  it('accepts equal keys in separate objects and escaped quotes and backslashes', () => {
    const result = decodeTelegramStrictJson(
      bytes('{"left":{"a":"quote: \\" slash: \\\\"},"right":{"a":"tab\\tnewline\\n"}}'),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual({
        left: { a: 'quote: " slash: \\' },
        right: { a: 'tab\tnewline\n' },
      });
    }
  });

  it('accepts braces, brackets and commas inside strings', () => {
    const result = decodeTelegramStrictJson(
      bytes('{"text":"{not an object}, [not an array], \\"quoted\\": true"}'),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.text).toBe('{not an object}, [not an array], "quoted": true');
    }
  });

  it('enforces the depth boundary at 32 containers', () => {
    const allowed = `{"a":${'['.repeat(TELEGRAM_STRICT_JSON_MAX_DEPTH - 1)}0${']'.repeat(TELEGRAM_STRICT_JSON_MAX_DEPTH - 1)}}`;
    expect(decodeTelegramStrictJson(bytes(allowed)).ok).toBe(true);

    const tooDeep = `{"a":${'['.repeat(TELEGRAM_STRICT_JSON_MAX_DEPTH)}0${']'.repeat(TELEGRAM_STRICT_JSON_MAX_DEPTH)}}`;
    expect(decodeTelegramStrictJson(bytes(tooDeep))).toEqual({
      ok: false,
      reason: 'nesting_too_deep',
    });

    const pathological = `{"a":${'['.repeat(5000)}0${']'.repeat(5000)}}`;
    expect(decodeTelegramStrictJson(bytes(pathological))).toEqual({
      ok: false,
      reason: 'nesting_too_deep',
    });
  });

  it('bounds large arrays and large objects by the explicit node cap', () => {
    const array = `{"a":[${Array.from({ length: TELEGRAM_STRICT_JSON_MAX_NODES - 1 }, () => '0').join(',')}]}`;
    expect(decodeTelegramStrictJson(bytes(array))).toEqual({
      ok: false,
      reason: 'too_many_nodes',
    });
    const objectEntries = Array.from(
      { length: TELEGRAM_STRICT_JSON_MAX_NODES },
      (_, index) => `"k${index}":0`,
    ).join(',');
    const object = `{${objectEntries}}`;
    expect(object.length).toBeLessThan(65_536);
    expect(decodeTelegramStrictJson(bytes(object))).toEqual({
      ok: false,
      reason: 'too_many_nodes',
    });
  });

  it('rejects malformed numbers and non-finite numeric values', () => {
    for (const bad of ['{"n":01}', '{"n":+1}', '{"n":1.}', '{"n":.1}', '{"n":1e}', '{"n":NaN}', '{"n":1e400}']) {
      expect(decodeTelegramStrictJson(bytes(bad))).toEqual({
        ok: false,
        reason: 'malformed_json',
      });
    }
    const result = decodeTelegramStrictJson(bytes('{"n":-12.5e2}'));
    expect(result.ok && result.value.n).toBe(-1250);
  });

  it('never interprets prototype-related property names through inheritance', () => {
    const result = decodeTelegramStrictJson(
      bytes('{"__proto__":{"polluted":true},"constructor":1,"prototype":2,"toString":"own"}'),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.getPrototypeOf(result.value)).toBeNull();
      expect(Object.prototype.hasOwnProperty.call(result.value, '__proto__')).toBe(true);
      expect(result.value.constructor).toBe(1);
      expect(result.value.prototype).toBe(2);
      expect(result.value.toString).toBe('own');
      expect(Object.prototype.hasOwnProperty.call(result.value, 'toString')).toBe(true);
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(decodeTelegramStrictJson(bytes('{"__proto__":1,"__proto__":2}'))).toEqual({
      ok: false,
      reason: 'duplicate_key',
    });
  });

  it('rejects unsupported top-level values', () => {
    for (const bad of ['[]', 'null', '"text"', '1', 'true', 'false']) {
      expect(decodeTelegramStrictJson(bytes(bad))).toEqual({
        ok: false,
        reason: 'invalid_top_level',
      });
    }
  });

  it('rejects BOM and lone Unicode surrogate escapes', () => {
    expect(decodeTelegramStrictJson(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), bytes('{}')]))).toEqual({
      ok: false,
      reason: 'malformed_json',
    });
    expect(decodeTelegramStrictJson(bytes('{"a":"\\uD800"}'))).toEqual({
      ok: false,
      reason: 'malformed_json',
    });
    expect(decodeTelegramStrictJson(bytes('{"a":"\\uDC00"}'))).toEqual({
      ok: false,
      reason: 'malformed_json',
    });
    expect(decodeTelegramStrictJson(bytes('{"a":"\\uD800\\u0041"}'))).toEqual({
      ok: false,
      reason: 'malformed_json',
    });
  });

  it('accepts exact 65,535 and 65,536 byte bodies and rejects 65,537 bytes', () => {
    const base = '{"update_id":1,"message":{"from":{"id":1},"chat":{"id":1,"type":"private"},"text":"/start"}}';
    for (const size of [65_535, 65_536]) {
      const padded = padToBytes(base, size);
      expect(padded.byteLength).toBe(size);
      const result = decodeTelegramStrictJson(padded);
      expect(result.ok).toBe(true);
    }
    const tooLarge = padToBytes(base, 65_537);
    expect(tooLarge.byteLength).toBe(65_537);
    expect(decodeTelegramStrictJson(tooLarge)).toEqual({
      ok: false,
      reason: 'payload_too_large',
    });
  });
});

describe('numeric decoder regression (Phase 1B.3B)', () => {
  it('classifies 1e-1 as non-integer', () => {
    expect(isExactIntegerToken('1e-1')).toBe(false);
    const result = decodeTelegramStrictJson(Buffer.from('{"n":1e-1}'));
    expect(result.ok).toBe(true);
  });

  it('classifies 1e-2 as non-integer', () => {
    expect(isExactIntegerToken('1e-2')).toBe(false);
    const result = decodeTelegramStrictJson(Buffer.from('{"n":1e-2}'));
    expect(result.ok).toBe(true);
  });

  it('accepts 0e-100', () => {
    const result = decodeTelegramStrictJson(Buffer.from('{"update_id":0e-100}'));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.update_id).toBe(0);
    }
  });

  it('accepts exactly representable decimal integers', () => {
    for (const token of ['1.0', '2.00', '42.000']) {
      const result = decodeTelegramStrictJson(Buffer.from(`{"n":${token}}`));
      expect(result.ok).toBe(true);
    }
  });

  it('accepts exact exponent-form integers', () => {
    for (const token of ['1e3', '1.25e2', '1e0']) {
      const result = decodeTelegramStrictJson(Buffer.from(`{"n":${token}}`));
      expect(result.ok).toBe(true);
    }
  });

  it('rejects fractional values that round to integer values', () => {
    for (const token of ['1.00000000000000001', '1.99999999999999999']) {
      expect(decodeTelegramStrictJson(Buffer.from(`{"update_id":${token}}`))).toEqual({
        ok: false,
        reason: 'malformed_json',
      });
    }
  });

  it('keeps unsafe identifiers as decoded numbers for normalizer rejection', () => {
    const result = decodeTelegramStrictJson(Buffer.from(`{"update_id":${Number.MAX_SAFE_INTEGER + 1}}`));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(typeof result.value.update_id).toBe('number');
    }
  });

  it('accepts valid unrelated decimal values', () => {
    const result = decodeTelegramStrictJson(Buffer.from('{"ratio":1.25}'));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.ratio).toBe(1.25);
    }
  });

  it('classifies integer tokens correctly', () => {
    expect(isExactIntegerToken('0e-100')).toBe(true);
    expect(isExactIntegerToken('1.0')).toBe(true);
    expect(isExactIntegerToken('1e3')).toBe(true);
    expect(isExactIntegerToken('1.25e2')).toBe(true);
    expect(isExactIntegerToken('1.00000000000000001')).toBe(false);
    expect(isExactIntegerToken('1.25')).toBe(false);
  });
});

describe('numeric identifier precision', () => {
  it('rejects fractional tokens that round to an integer', () => {
    expect(decodeTelegramStrictJson(Buffer.from('{"update_id":1.00000000000000001}'))).toEqual({
      ok: false,
      reason: 'malformed_json',
    });
    expect(decodeTelegramStrictJson(Buffer.from('{"update_id":1.99999999999999999}'))).toEqual({
      ok: false,
      reason: 'malformed_json',
    });
  });

  it('preserves exact integer and unrelated decimal values', () => {
    const integer = decodeTelegramStrictJson(Buffer.from('{"update_id":123}'));
    expect(integer.ok).toBe(true);
    if (integer.ok) {
      expect(integer.value.update_id).toBe(123);
    }

    const decimal = decodeTelegramStrictJson(Buffer.from('{"ratio":1.25}'));
    expect(decimal.ok).toBe(true);
    if (decimal.ok) {
      expect(decimal.value.ratio).toBe(1.25);
    }

    const exponent = decodeTelegramStrictJson(Buffer.from('{"count":1.25e2}'));
    expect(exponent.ok).toBe(true);
    if (exponent.ok) {
      expect(exponent.value.count).toBe(125);
    }
  });

  it('keeps large unsafe integers as decoded numbers for normalizer rejection', () => {
    const result = decodeTelegramStrictJson(Buffer.from(`{"update_id":${Number.MAX_SAFE_INTEGER + 1}}`));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(typeof result.value.update_id).toBe('number');
    }
  });
});
