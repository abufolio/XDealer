import { TextDecoder } from 'node:util';

import { TELEGRAM_WEBHOOK_MAX_BODY_BYTES } from './telegram-webhook-body.js';

export const TELEGRAM_STRICT_JSON_MAX_DEPTH = 32 as const;
/** Bounded node count: maximum body size divided by 16 bytes. */
export const TELEGRAM_STRICT_JSON_MAX_NODES = TELEGRAM_WEBHOOK_MAX_BODY_BYTES / 16;

export type TelegramStrictJsonFailureReason =
  | 'payload_too_large'
  | 'invalid_utf8'
  | 'malformed_json'
  | 'trailing_data'
  | 'duplicate_key'
  | 'nesting_too_deep'
  | 'too_many_nodes'
  | 'invalid_top_level';

export type TelegramStrictJsonResult =
  | { readonly ok: true; readonly value: Record<string, unknown> }
  | { readonly ok: false; readonly reason: TelegramStrictJsonFailureReason };

class StrictJsonError extends Error {
  constructor(readonly reason: TelegramStrictJsonFailureReason) {
    super(reason);
    this.name = 'StrictJsonError';
  }
}

const NUMBER_PATTERN = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
const HEX4_PATTERN = /^[0-9a-fA-F]{4}$/;

/** Whether a JSON number token is mathematically an integer. */
export function isExactIntegerToken(token: string): boolean {
  const normalized = token.toLowerCase();
  const exponentIndex = normalized.indexOf('e');
  const mantissa = exponentIndex === -1 ? normalized : normalized.slice(0, exponentIndex);
  const exponent = exponentIndex === -1 ? 0 : Number(normalized.slice(exponentIndex + 1));
  const sign = mantissa.startsWith('-') ? -1 : 1;
  const unsigned = sign === -1 ? mantissa.slice(1) : mantissa;
  const decimalIndex = unsigned.indexOf('.');
  const digits = decimalIndex === -1 ? unsigned : unsigned.slice(0, decimalIndex) + unsigned.slice(decimalIndex + 1);
  const decimalPlaces = decimalIndex === -1 ? 0 : unsigned.length - decimalIndex - 1;
  const scale = exponent - decimalPlaces;
  if (scale >= 0) {
    return true;
  }
  const requiredZeros = -scale;
  if (/^0+$/.test(digits)) {
    return true;
  }
  if (requiredZeros > digits.length) {
    return false;
  }
  if (requiredZeros === 0) {
    return true;
  }
  return digits.slice(digits.length - requiredZeros).split('').every((character) => character === '0');
}

function fail(reason: TelegramStrictJsonFailureReason): never {
  throw new StrictJsonError(reason);
}

class StrictJsonParser {
  #pos = 0;
  #nodes = 0;
  readonly #text: string;

  constructor(text: string) {
    this.#text = text;
  }

  skipWhitespace(): void {
    while (this.#pos < this.#text.length) {
      const code = this.#text.charCodeAt(this.#pos);
      if (code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) {
        this.#pos += 1;
      } else {
        break;
      }
    }
  }

  atEnd(): boolean {
    return this.#pos >= this.#text.length;
  }

  parseRoot(): Record<string, unknown> {
    this.skipWhitespace();
    if (this.atEnd()) {
      fail('malformed_json');
    }
    const value = this.#parseValue(0);
    this.skipWhitespace();
    if (!this.atEnd()) {
      fail('trailing_data');
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      fail('invalid_top_level');
    }
    return value as Record<string, unknown>;
  }

  #parseValue(containerDepth: number): unknown {
    this.#nodes += 1;
    if (this.#nodes > TELEGRAM_STRICT_JSON_MAX_NODES) {
      fail('too_many_nodes');
    }
    if (this.#pos >= this.#text.length) {
      fail('malformed_json');
    }
    const ch = this.#text[this.#pos];
    if (ch === '{') {
      return this.#parseObject(containerDepth);
    }
    if (ch === '[') {
      return this.#parseArray(containerDepth);
    }
    if (ch === '"') {
      return this.#parseString();
    }
    if (ch === '-' || (ch !== undefined && ch >= '0' && ch <= '9')) {
      return this.#parseNumber();
    }
    if (this.#text.startsWith('true', this.#pos)) {
      this.#pos += 4;
      return true;
    }
    if (this.#text.startsWith('false', this.#pos)) {
      this.#pos += 5;
      return false;
    }
    if (this.#text.startsWith('null', this.#pos)) {
      this.#pos += 4;
      return null;
    }
    return fail('malformed_json');
  }

  #parseObject(containerDepth: number): Record<string, unknown> {
    const nextDepth = containerDepth + 1;
    if (nextDepth > TELEGRAM_STRICT_JSON_MAX_DEPTH) {
      fail('nesting_too_deep');
    }
    this.#pos += 1;
    const object: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    this.skipWhitespace();
    if (this.#text[this.#pos] === '}') {
      this.#pos += 1;
      return object;
    }
    for (;;) {
      this.skipWhitespace();
      if (this.#text[this.#pos] !== '"') {
        fail('malformed_json');
      }
      const key = this.#parseString();
      if (Object.prototype.hasOwnProperty.call(object, key)) {
        fail('duplicate_key');
      }
      this.skipWhitespace();
      if (this.#text[this.#pos] !== ':') {
        fail('malformed_json');
      }
      this.#pos += 1;
      this.skipWhitespace();
      const value = this.#parseValue(nextDepth);
      Object.defineProperty(object, key, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
      });
      this.skipWhitespace();
      const separator = this.#text[this.#pos];
      if (separator === ',') {
        this.#pos += 1;
        continue;
      }
      if (separator === '}') {
        this.#pos += 1;
        return object;
      }
      return fail('malformed_json');
    }
  }

  #parseArray(containerDepth: number): unknown[] {
    const nextDepth = containerDepth + 1;
    if (nextDepth > TELEGRAM_STRICT_JSON_MAX_DEPTH) {
      fail('nesting_too_deep');
    }
    this.#pos += 1;
    const array: unknown[] = [];
    this.skipWhitespace();
    if (this.#text[this.#pos] === ']') {
      this.#pos += 1;
      return array;
    }
    for (;;) {
      this.skipWhitespace();
      array.push(this.#parseValue(nextDepth));
      this.skipWhitespace();
      const separator = this.#text[this.#pos];
      if (separator === ',') {
        this.#pos += 1;
        continue;
      }
      if (separator === ']') {
        this.#pos += 1;
        return array;
      }
      return fail('malformed_json');
    }
  }

  #parseString(): string {
    if (this.#text[this.#pos] !== '"') {
      fail('malformed_json');
    }
    this.#pos += 1;
    let result = '';
    for (;;) {
      if (this.#pos >= this.#text.length) {
        fail('malformed_json');
      }
      const code = this.#text.charCodeAt(this.#pos);
      if (code === 0x22) {
        this.#pos += 1;
        return result;
      }
      if (code < 0x20) {
        fail('malformed_json');
      }
      if (code === 0x5c) {
        this.#pos += 1;
        if (this.#pos >= this.#text.length) {
          fail('malformed_json');
        }
        const escape = this.#text[this.#pos];
        switch (escape) {
          case '"':
            result += '"';
            this.#pos += 1;
            break;
          case '\\':
            result += '\\';
            this.#pos += 1;
            break;
          case '/':
            result += '/';
            this.#pos += 1;
            break;
          case 'b':
            result += '\b';
            this.#pos += 1;
            break;
          case 'f':
            result += '\f';
            this.#pos += 1;
            break;
          case 'n':
            result += '\n';
            this.#pos += 1;
            break;
          case 'r':
            result += '\r';
            this.#pos += 1;
            break;
          case 't':
            result += '\t';
            this.#pos += 1;
            break;
          case 'u': {
            const hexStart = this.#pos + 1;
            const first = this.#parseHex4(hexStart);
            this.#pos = hexStart + 4;
            if (first >= 0xd800 && first <= 0xdbff) {
              if (this.#text[this.#pos] !== '\\' || this.#text[this.#pos + 1] !== 'u') {
                fail('malformed_json');
              }
              const lowStart = this.#pos + 2;
              const second = this.#parseHex4(lowStart);
              if (second < 0xdc00 || second > 0xdfff) {
                fail('malformed_json');
              }
              this.#pos = lowStart + 4;
              const codePoint = 0x10000 + ((first - 0xd800) << 10) + (second - 0xdc00);
              result += String.fromCodePoint(codePoint);
            } else if (first >= 0xdc00 && first <= 0xdfff) {
              fail('malformed_json');
            } else {
              result += String.fromCharCode(first);
            }
            break;
          }
          default:
            fail('malformed_json');
        }
        continue;
      }
      if (code >= 0xd800 && code <= 0xdbff) {
        const next = this.#text.charCodeAt(this.#pos + 1);
        if (next < 0xdc00 || next > 0xdfff) {
          fail('malformed_json');
        }
        result += this.#text.slice(this.#pos, this.#pos + 2);
        this.#pos += 2;
        continue;
      }
      if (code >= 0xdc00 && code <= 0xdfff) {
        fail('malformed_json');
      }
      result += this.#text[this.#pos];
      this.#pos += 1;
    }
  }

  #parseHex4(start: number): number {
    const hex = this.#text.slice(start, start + 4);
    if (!HEX4_PATTERN.test(hex)) {
      fail('malformed_json');
    }
    return Number.parseInt(hex, 16);
  }

  #parseNumber(): number {
    NUMBER_PATTERN.lastIndex = this.#pos;
    const match = NUMBER_PATTERN.exec(this.#text);
    if (match === null) {
      fail('malformed_json');
    }
    this.#pos = NUMBER_PATTERN.lastIndex;
    const token = match[0];
    const value = Number(token);
    if (!Number.isFinite(value)) {
      fail('malformed_json');
    }
    // JSON numbers that are not mathematically integers may still convert to
    // an integer in JavaScript. Reject that lossy rounding so an identifier
    // such as update_id cannot turn 1.00000000000000001 into 1. Exact integer
    // values written with decimal or exponent syntax remain valid JSON numbers.
    if (!isExactIntegerToken(token) && Number.isInteger(value)) {
      fail('malformed_json');
    }
    return value;
  }
}

/**
 * Decode bounded Telegram webhook JSON bytes.
 *
 * - Counts input bytes, not characters, before decoding.
 * - Uses fatal UTF-8 decoding. A leading BOM is not ignored: `ignoreBOM: true`
 *   keeps U+FEFF in the text, and JSON grammar rejects it as malformed.
 * - Rejects unpaired UTF-16 surrogate escapes and rejects trailing data.
 * - Detects duplicate object keys after escape decoding, at every depth.
 * - Uses only JSON whitespace. Returned objects have a null prototype, so
 *   inherited properties and `__proto__` are never interpreted.
 * - Limits nesting depth to 32 containers and total nodes to 4096.
 * - Failures contain only a fixed reason and never include raw body text.
 */
export function decodeTelegramStrictJson(input: Uint8Array): TelegramStrictJsonResult {
  if (!(input instanceof Uint8Array)) {
    return { ok: false, reason: 'malformed_json' };
  }
  if (input.byteLength > TELEGRAM_WEBHOOK_MAX_BODY_BYTES) {
    return { ok: false, reason: 'payload_too_large' };
  }

  let text: string;
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    text = decoder.decode(input);
  } catch {
    return { ok: false, reason: 'invalid_utf8' };
  }

  try {
    const parser = new StrictJsonParser(text);
    return { ok: true, value: parser.parseRoot() };
  } catch (error) {
    if (error instanceof StrictJsonError) {
      return { ok: false, reason: error.reason };
    }
    return { ok: false, reason: 'malformed_json' };
  }
}
