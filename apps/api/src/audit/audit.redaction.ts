import { REDACTED } from '../logging/redaction.js';

/**
 * Redaction boundary for audit `before` and `after` payloads.
 *
 * Keys are normalized for matching only. Original audit text is preserved
 * outside redacted spans. Matching uses a bounded NFKC view. NFKC handles
 * compatibility forms and composed/decomposed sequences, but it does not map
 * Cyrillic or other homoglyphs to Latin letters. No transliteration is applied.
 *
 * Property names are measured in Unicode code points before any normalization.
 * Names longer than AUDIT_MAX_KEY_LENGTH are replaced by a bounded marker key
 * and their values are replaced without traversal. Normal-length names are
 * sanitized with the same free-text redaction policy as values. A key that
 * contains a secret or PII is replaced by its redacted form and its value is
 * replaced without traversal. Sanitized-key and marker collisions receive
 * deterministic `#1`, `#2` suffixes without overwriting preserved properties.
 * Output properties are own data properties, so `__proto__` is kept safely.
 *
 * Reached value policy:
 * - Strings, finite numbers, booleans and null are kept or redacted.
 * - Date becomes an ISO string. Error becomes redacted `name` and `message`.
 *   bigint becomes a decimal string. function and symbol become their bounded
 *   bracket labels.
 * - Non-finite numbers reject. Unsupported object values reached during
 *   traversal reject (Buffer, typed arrays, ArrayBuffer/DataView, Map, Set,
 *   RegExp, boxed primitives and class instances).
 * - Values under sensitive, phone or oversized keys are not traversed.
 *   Sensitive and oversized values are replaced. Phone strings are masked and
 *   other phone values are replaced.
 * - Circular and shared references become markers. Values beyond the depth or
 *   global node limit become markers. Markers do not consume extra nodes.
 *   Values hidden by a key policy or a limit are not rejected even when they
 *   would be unsupported if reached.
 *
 * Payload processing uses one budget per audit record. The root value, each
 * object property and each array element consume one node. Sensitive, phone,
 * redacted-key and oversized-key properties consume one node and are not
 * traversed. At the limit, the remaining content is omitted and marked.
 *
 * Strings process a bounded prefix before NFKC matching. A partial secret at the
 * truncation boundary is redacted or omitted; it is not stored as readable text.
 * Bounded output redaction keeps complete replacement markers and never splits
 * a secret or marker at the output limit.
 *
 * Product phone numbers are E.164 (AUTHENTICATION.md / DATABASE_DESIGN.md).
 * Local separated formats are also masked as a conservative security measure,
 * not as a product validation policy. Bare local digit strings are not masked.
 * Accepted local phone formats and numeric business identifier formats remain
 * open product decisions.
 */

export const AUDIT_PAYLOAD_NODE_LIMIT = 1000;
export const AUDIT_MAX_KEY_LENGTH = 128;

const SENSITIVE_KEY_SUFFIXES = [
  'password',
  'passwd',
  'pwd',
  'passphrase',
  'passcode',
  'passwordvalue',
  'secret',
  'secretvalue',
  'token',
  'tokenvalue',
  'apikey',
  'apikeyvalue',
  'accesskey',
  'accesskeyvalue',
  'privatekey',
  'privatekeyvalue',
  'authorization',
  'authorizationheader',
  'authorizationvalue',
  'cookie',
  'otp',
  'otpvalue',
  'credential',
  'credentials',
  'jwt',
  'jwtvalue',
  'bearer',
  'cvv',
  'hash',
  'hashvalue',
] as const;

const SENSITIVE_KEY_ALIASES = new Set([
  'auth',
  'pass',
  'pin',
  'pincode',
  'pinvalue',
  'pinnumber',
  'userpin',
  'mpin',
  'authheader',
  'authdata',
  'authkey',
  'authcode',
  'authsecret',
  'authtoken',
  'otpcode',
  'initdata',
  'sessionid',
  'sessionkey',
  'secretkey',
]);

const PHONE_KEY_ALIASES = new Set([
  'phone',
  'phonenumber',
  'mobile',
  'mobilephone',
  'mobilenumber',
  'msisdn',
  'telephone',
  'telephonenumber',
  'tel',
  'telno',
  'telnumber',
  'contactnumber',
  'contactphone',
]);

const STIR_KEY_ALIASES = new Set(['stirnumber', 'stirvalue']);

const MAX_DEPTH = 8;
const MAX_ARRAY_ITEMS = 100;
const MAX_STRING_LENGTH = 2000;
const MAX_STRING_LOOKAHEAD_CODE_POINTS = 256;
const MAX_STRING_INPUT_CODE_POINTS = MAX_STRING_LENGTH + MAX_STRING_LOOKAHEAD_CODE_POINTS;

const OBJECT_TRUNCATION_KEY = '[TRUNCATED]';
const OVERSIZED_KEY_MARKER = `[REDACTED: key exceeds max length ${AUDIT_MAX_KEY_LENGTH}]`;

const COMBINING_MARK_PATTERN = /\p{M}/u;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g;
const URL_CREDENTIAL_PATTERN = /(\b[a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]+@/gi;

// Keys in free text use the same normalization as structured keys. The pattern
// accepts separators inside the key token, then classifies the captured key with
// classifyKey so slash/colon variants and value-suffixed aliases stay consistent.
const FREE_TEXT_KEY_PATTERN = String.raw`[\p{L}\p{N}][\p{L}\p{N}._:/-]*`;
const FREE_TEXT_FIELD_PATTERN = String.raw`["']?${FREE_TEXT_KEY_PATTERN}["']?\s*(?:=|:|%3d|%3a)`;
const SECRET_ASSIGNMENT_PATTERN = new RegExp(
  String.raw`((["']?)(${FREE_TEXT_KEY_PATTERN})\2\s*(?:=|:|%3d|%3a)\s*)(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)$|'((?:[^'\\]|\\.)*)$|([^\s,;&\n\r}]+(?:\s+(?!${FREE_TEXT_FIELD_PATTERN})[^\s,;&\n\r}]+)*))`,
  'giu',
);

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const LONG_HEX_PATTERN = /\b[a-f0-9]{32,}\b/gi;
const PHONE_VALUE_PATTERN =
  /(?<!\d)(?:\+\d(?:[\s().-]?\d){6,14}|998[\s.-]?\d{2}[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}|\d{2}[\s.-]\d{3}[\s.-]\d{2}[\s.-]\d{2})(?!\d)/g;

const STRING_TRUNCATION_SUFFIX = `[TRUNCATED: string limit ${MAX_STRING_LENGTH}]`;
const GLOBAL_NODE_TRUNCATION = `[TRUNCATED: global node limit ${AUDIT_PAYLOAD_NODE_LIMIT} exceeded]`;
const OBJECT_TRUNCATION_MARKER = `[TRUNCATED: global node limit ${AUDIT_PAYLOAD_NODE_LIMIT} exceeded; remaining object keys omitted]`;

export interface AuditRedactionBudget {
  nodes: number;
}

export function createAuditRedactionBudget(): AuditRedactionBudget {
  return { nodes: 0 };
}

interface TextSpan {
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
}

interface NormalizedView {
  readonly text: string;
  readonly starts: number[];
  readonly ends: number[];
}

interface TraversalState {
  readonly budget: AuditRedactionBudget;
  readonly active: WeakSet<object>;
  readonly visited: WeakSet<object>;
}

/**
 * Scrub credentials embedded in a free-text audit value.
 *
 * JSON-style quoted keys and values, single-quoted values, colon/assignment
 * forms, multi-word unquoted values, and slash/colon key separators are handled.
 * URL-encoded separators (`%3D` for `=`, `%3A` for `:`) are recognized. Other
 * arbitrary encodings, such as base64, are not decoded. Unlabelled arbitrary
 * secrets cannot be detected by pattern matching.
 */
export function redactAuditString(value: string): string {
  const bounded = takeCodePointPrefix(value, MAX_STRING_INPUT_CODE_POINTS);
  const redacted = redactBoundedAuditString(bounded.prefix);
  return truncateAuditString(redacted, bounded.truncated);
}

/**
 * Redact free text and bound the output to maxCodePoints code points.
 * Replacements apply as complete units. A replacement that would cross the
 * output limit is omitted, so no secret or marker is split.
 */
export function redactAuditStringWithinLimit(value: string, maxCodePoints: number): string {
  if (maxCodePoints <= 0) {
    return '';
  }
  const bounded = takeCodePointPrefix(value, MAX_STRING_INPUT_CODE_POINTS);
  return redactBoundedAuditString(bounded.prefix, maxCodePoints);
}

function redactBoundedAuditString(value: string, maxOutputCodePoints?: number): string {
  const view = buildNormalizedView(value);
  const spans: TextSpan[] = [];

  const addNormalizedSpan = (
    normalizedStart: number,
    normalizedEnd: number,
    replacement: string,
  ): void => {
    if (normalizedEnd <= normalizedStart) {
      return;
    }
    const start = view.starts[normalizedStart];
    const end = view.ends[normalizedEnd - 1];
    if (start === undefined || end === undefined) {
      return;
    }
    if (spans.some((span) => start < span.end && end > span.start)) {
      return;
    }
    spans.push({ start, end, replacement });
  };

  for (const match of view.text.matchAll(BEARER_PATTERN)) {
    const index = match.index;
    addNormalizedSpan(index, index + match[0].length, `Bearer ${REDACTED}`);
  }

  for (const match of view.text.matchAll(JWT_PATTERN)) {
    const index = match.index;
    addNormalizedSpan(index, index + match[0].length, REDACTED);
  }

  for (const match of view.text.matchAll(URL_CREDENTIAL_PATTERN)) {
    const index = match.index;
    const scheme = match[1] ?? '';
    addNormalizedSpan(
      index + scheme.length,
      index + match[0].length,
      `${REDACTED}@`,
    );
  }

  const assignmentPattern = new RegExp(
    SECRET_ASSIGNMENT_PATTERN.source,
    SECRET_ASSIGNMENT_PATTERN.flags,
  );
  let assignmentMatch: RegExpExecArray | null;
  while ((assignmentMatch = assignmentPattern.exec(view.text)) !== null) {
    const index = assignmentMatch.index;
    const prefix = assignmentMatch[1] ?? '';
    const key = assignmentMatch[3] ?? '';
    if (classifyKey(key) !== 'redact') {
      // Continue inside the consumed text so a sensitive assignment nested
      // inside a non-sensitive value is not skipped.
      assignmentPattern.lastIndex = index + Math.max(1, prefix.length);
      continue;
    }

    const doubleQuoted = assignmentMatch[4];
    const singleQuoted = assignmentMatch[5];
    const openDoubleQuoted = assignmentMatch[6];
    const openSingleQuoted = assignmentMatch[7];
    const unquoted = assignmentMatch[8];
    const secret =
      doubleQuoted ?? singleQuoted ?? openDoubleQuoted ?? openSingleQuoted ?? unquoted ?? '';
    if (secret.length === 0) {
      continue;
    }
    const quoted =
      doubleQuoted !== undefined ||
      singleQuoted !== undefined ||
      openDoubleQuoted !== undefined ||
      openSingleQuoted !== undefined;
    const valueStart = index + prefix.length + (quoted ? 1 : 0);
    addNormalizedSpan(valueStart, valueStart + secret.length, REDACTED);
  }

  for (const match of view.text.matchAll(EMAIL_PATTERN)) {
    const index = match.index;
    addNormalizedSpan(index, index + match[0].length, REDACTED);
  }

  for (const match of view.text.matchAll(LONG_HEX_PATTERN)) {
    const index = match.index;
    addNormalizedSpan(index, index + match[0].length, REDACTED);
  }

  for (const match of view.text.matchAll(PHONE_VALUE_PATTERN)) {
    const index = match.index;
    addNormalizedSpan(index, index + match[0].length, maskPhone(match[0]));
  }

  return maxOutputCodePoints === undefined
    ? applySpans(value, spans)
    : applySpansBounded(value, spans, maxOutputCodePoints);
}

/**
 * Return a redacted copy of an audit JSON payload. The input is not changed.
 * Pass one shared budget to both `before` and `after` for a single per-record
 * resource limit. Without a budget, this call creates its own budget.
 */
export function redactAuditPayload(
  value: unknown,
  budget: AuditRedactionBudget = createAuditRedactionBudget(),
): unknown {
  return redactInternal(value, 0, {
    budget,
    active: new WeakSet<object>(),
    visited: new WeakSet<object>(),
  });
}

function redactInternal(value: unknown, depth: number, state: TraversalState): unknown {
  if (state.budget.nodes >= AUDIT_PAYLOAD_NODE_LIMIT) {
    return GLOBAL_NODE_TRUNCATION;
  }
  state.budget.nodes += 1;

  if (value === null || value === undefined) {
    return value;
  }

  if (depth >= MAX_DEPTH) {
    return `[TRUNCATED: max depth ${MAX_DEPTH} exceeded]`;
  }

  switch (typeof value) {
    case 'string':
      return redactAuditString(value);
    case 'number':
      if (!Number.isFinite(value)) {
        throw new Error(`Unsupported audit payload number: ${String(value)}.`);
      }
      return value;
    case 'boolean':
      return value;
    case 'bigint':
      return value.toString();
    case 'function':
    case 'symbol':
      return `[${typeof value}]`;
    default:
      break;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (value instanceof Error) {
    return {
      name: redactAuditString(value.name),
      message: redactAuditString(value.message),
    };
  }

  if (Array.isArray(value)) {
    if (state.active.has(value)) {
      return '[Circular]';
    }
    if (state.visited.has(value)) {
      return '[Shared reference]';
    }
    state.active.add(value);
    const arrayLimit = Math.min(value.length, MAX_ARRAY_ITEMS);
    const kept: unknown[] = [];
    let index = 0;
    for (; index < arrayLimit; index += 1) {
      if (state.budget.nodes >= AUDIT_PAYLOAD_NODE_LIMIT) {
        break;
      }
      const redacted = redactInternal(value[index], depth + 1, state);
      kept.push(redacted === undefined ? null : redacted);
    }
    if (index < arrayLimit) {
      kept.push(
        `[TRUNCATED: global node limit ${AUDIT_PAYLOAD_NODE_LIMIT} exceeded; ${value.length - index} array items omitted]`,
      );
    } else if (value.length > MAX_ARRAY_ITEMS) {
      kept.push(`[TRUNCATED: ${value.length - MAX_ARRAY_ITEMS} array items omitted]`);
    }
    state.active.delete(value);
    state.visited.add(value);
    return kept;
  }

  if (typeof value === 'object') {
    assertSupportedObject(value);
    if (state.active.has(value)) {
      return '[Circular]';
    }
    if (state.visited.has(value)) {
      return '[Shared reference]';
    }
    state.active.add(value);
    const record = value as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    let truncated = false;
    for (const key in record) {
      if (!Object.prototype.hasOwnProperty.call(record, key)) {
        continue;
      }
      if (state.budget.nodes >= AUDIT_PAYLOAD_NODE_LIMIT) {
        truncated = true;
        break;
      }
      if (exceedsCodePointLimit(key, AUDIT_MAX_KEY_LENGTH)) {
        state.budget.nodes += 1;
        defineOutputProperty(output, OVERSIZED_KEY_MARKER, REDACTED);
        continue;
      }
      const keyKind = classifyKey(key);
      const sanitizedKey = redactAuditString(key);
      const keyWasRedacted = sanitizedKey !== key;
      if (keyWasRedacted || keyKind === 'redact') {
        state.budget.nodes += 1;
        defineOutputProperty(output, sanitizedKey, REDACTED);
      } else if (keyKind === 'phone') {
        state.budget.nodes += 1;
        const rawValue = record[key];
        defineOutputProperty(
          output,
          sanitizedKey,
          typeof rawValue === 'string' ? maskPhone(rawValue) : REDACTED,
        );
      } else {
        const redacted = redactInternal(record[key], depth + 1, state);
        if (redacted !== undefined) {
          defineOutputProperty(output, sanitizedKey, redacted);
        }
      }
    }
    if (truncated) {
      addObjectTruncationMarker(output);
    }
    state.active.delete(value);
    state.visited.add(value);
    return output;
  }

  return String(value);
}

function addObjectTruncationMarker(output: Record<string, unknown>): void {
  defineOutputProperty(output, OBJECT_TRUNCATION_KEY, OBJECT_TRUNCATION_MARKER);
}

function defineOutputProperty(
  output: Record<string, unknown>,
  baseKey: string,
  value: unknown,
): void {
  let uniqueKey = baseKey;
  let suffix = 1;
  while (Object.prototype.hasOwnProperty.call(output, uniqueKey)) {
    uniqueKey = `${baseKey}#${suffix}`;
    suffix += 1;
  }
  Object.defineProperty(output, uniqueKey, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function exceedsCodePointLimit(value: string, maxCodePoints: number): boolean {
  if (value.length <= maxCodePoints) {
    return false;
  }
  const iterator = value[Symbol.iterator]();
  let codePoints = 0;
  while (codePoints <= maxCodePoints) {
    const next = iterator.next();
    if (next.done) {
      return false;
    }
    codePoints += 1;
  }
  return true;
}

type KeyKind = 'phone' | 'redact' | 'normal';

function classifyKey(key: string): KeyKind {
  const normalized = key
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');

  if (isPhoneKey(normalized)) {
    return 'phone';
  }
  if (isEmailKey(normalized) || isStirKey(normalized) || isSensitiveKey(normalized)) {
    return 'redact';
  }
  return 'normal';
}

function isPhoneKey(key: string): boolean {
  if (key === 'microphone' || key === 'microphones') {
    return false;
  }
  return (
    PHONE_KEY_ALIASES.has(key) ||
    key.endsWith('phone') ||
    key.endsWith('phonenumber') ||
    key.endsWith('mobilenumber') ||
    key.endsWith('contactnumber')
  );
}

function isEmailKey(key: string): boolean {
  return (
    key === 'mail' ||
    key === 'email' ||
    key === 'emailaddress' ||
    key.endsWith('email') ||
    key.endsWith('emailaddress')
  );
}

function isStirKey(key: string): boolean {
  return STIR_KEY_ALIASES.has(key) || key === 'stir' || key.endsWith('stir');
}

function isSensitiveKey(key: string): boolean {
  if (SENSITIVE_KEY_ALIASES.has(key)) {
    return true;
  }
  return SENSITIVE_KEY_SUFFIXES.some((suffix) => key.endsWith(suffix));
}

function assertSupportedObject(value: object): void {
  if (Buffer.isBuffer(value)) {
    throw unsupportedType('Buffer');
  }
  if (ArrayBuffer.isView(value)) {
    throw unsupportedType(value.constructor?.name ?? 'typed array');
  }
  if (value instanceof ArrayBuffer) {
    throw unsupportedType('ArrayBuffer');
  }

  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw unsupportedType(value.constructor?.name ?? 'class instance');
  }
}

function unsupportedType(name: string): Error {
  return new Error(`Unsupported audit payload value type: ${name}.`);
}

function buildNormalizedView(value: string): NormalizedView {
  let text = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let originalIndex = 0;
  let chunk = '';
  let chunkStart = 0;
  let chunkEnd = 0;

  const flushChunk = (): void => {
    if (chunk.length === 0) {
      return;
    }
    const normalized = chunk.normalize('NFKC');
    text += normalized;
    for (let index = 0; index < normalized.length; index += 1) {
      starts.push(chunkStart);
      ends.push(chunkEnd);
    }
    chunk = '';
  };

  for (const character of value) {
    const start = originalIndex;
    const end = start + character.length;
    originalIndex = end;

    if (chunk.length === 0) {
      chunk = character;
      chunkStart = start;
      chunkEnd = end;
    } else if (COMBINING_MARK_PATTERN.test(character)) {
      chunk += character;
      chunkEnd = end;
    } else {
      flushChunk();
      chunk = character;
      chunkStart = start;
      chunkEnd = end;
    }
  }
  flushChunk();

  return { text, starts, ends };
}

function applySpans(value: string, spans: readonly TextSpan[]): string {
  if (spans.length === 0) {
    return value;
  }
  const sorted = [...spans].sort((left, right) => left.start - right.start);
  let cursor = 0;
  let output = '';
  for (const span of sorted) {
    output += value.slice(cursor, span.start);
    output += span.replacement;
    cursor = span.end;
  }
  output += value.slice(cursor);
  return output;
}

function applySpansBounded(
  value: string,
  spans: readonly TextSpan[],
  maxCodePoints: number,
): string {
  if (maxCodePoints <= 0) {
    return '';
  }
  const sorted = [...spans].sort((left, right) => left.start - right.start);
  let output = '';
  let remaining = maxCodePoints;
  let cursor = 0;
  for (const span of sorted) {
    const literal = takeTextWithinBudget(value.slice(cursor, span.start), remaining);
    output += literal.text;
    remaining -= literal.codePoints;
    if (!literal.complete || remaining === 0) {
      return output;
    }
    const replacement = takeTextWithinBudget(span.replacement, remaining);
    if (!replacement.complete) {
      return output;
    }
    output += replacement.text;
    remaining -= replacement.codePoints;
    cursor = span.end;
    if (remaining === 0) {
      return output;
    }
  }
  const tail = takeTextWithinBudget(value.slice(cursor), remaining);
  return output + tail.text;
}

function takeTextWithinBudget(
  value: string,
  maxCodePoints: number,
): { text: string; codePoints: number; complete: boolean } {
  if (maxCodePoints <= 0) {
    return { text: '', codePoints: 0, complete: value.length === 0 };
  }
  let text = '';
  let codePoints = 0;
  for (const character of value) {
    if (codePoints === maxCodePoints) {
      return { text, codePoints, complete: false };
    }
    text += character;
    codePoints += 1;
  }
  return { text, codePoints, complete: true };
}

function takeCodePointPrefix(
  value: string,
  maxCodePoints: number,
): { prefix: string; truncated: boolean } {
  if (value.length <= maxCodePoints) {
    return { prefix: value, truncated: false };
  }

  let codePoints = 0;
  let cutIndex = 0;
  for (const character of value) {
    if (codePoints === maxCodePoints) {
      return { prefix: value.slice(0, cutIndex), truncated: true };
    }
    codePoints += 1;
    cutIndex += character.length;
  }
  return { prefix: value.slice(0, cutIndex), truncated: false };
}

function truncateAuditString(value: string, forceTruncated: boolean): string {
  if (!forceTruncated && value.length <= MAX_STRING_LENGTH) {
    return value;
  }

  let codePoints = 0;
  let cutIndex = 0;
  let limitExceeded = false;
  for (const character of value) {
    if (codePoints === MAX_STRING_LENGTH) {
      limitExceeded = true;
      break;
    }
    codePoints += 1;
    cutIndex += character.length;
  }

  if (limitExceeded) {
    return `${value.slice(0, cutIndex)}${STRING_TRUNCATION_SUFFIX}`;
  }
  if (forceTruncated) {
    return `${value}${STRING_TRUNCATION_SUFFIX}`;
  }
  return value;
}

function maskPhone(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.length <= 4) {
    return REDACTED;
  }
  return `***${digits.slice(-4)}`;
}
