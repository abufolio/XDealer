/**
 * Redaction for logs.
 *
 * Two layers protect a log line:
 *
 * - A key that looks sensitive (`password`, `token`, `authorization`, ...) is
 *   replaced as a whole, so its value never reaches the stream.
 * - Every string is scrubbed for embedded credentials: bearer tokens, JWTs,
 *   URL user:password pairs and `key=value` pairs.
 *
 * Redaction runs before pino, so the pino stream never sees a raw secret.
 */

export const REDACTED = '[REDACTED]';

/** Key names whose values are always replaced. */
const SENSITIVE_KEY =
  /(?:pass(?:word|wd)?|secret|token|authorization|cookie|otp|api[_-]?key|access[_-]?key|credential|private[_-]?key|session[_-]?id)/i;

const MAX_DEPTH = 6;
const MAX_ARRAY_ITEMS = 20;
const MAX_STRING_LENGTH = 2000;

/** Replace credentials embedded in free text. */
export function redactString(value: string): string {
  const trimmed =
    value.length > MAX_STRING_LENGTH ? `${value.slice(0, MAX_STRING_LENGTH)}[truncated]` : value;

  return trimmed
    .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, `Bearer ${REDACTED}`)
    .replace(/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g, REDACTED)
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]+@/gi, `$1${REDACTED}@`)
    .replace(
      /(\b(?:password|passwd|secret|token|otp|api[_-]?key|access[_-]?key)=)[^&\s,;"']+/gi,
      `$1${REDACTED}`,
    );
}

/** Return a copy of `value` that is safe to log. The input is not changed. */
export function redactValue(value: unknown): unknown {
  return redactInternal(value, 0, new WeakSet<object>());
}

function redactInternal(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  switch (typeof value) {
    case 'string':
      return redactString(value);
    case 'number':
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
    const stack = value.stack === undefined ? undefined : redactString(value.stack);
    return {
      name: value.name,
      message: redactString(value.message),
      ...(stack === undefined ? {} : { stack }),
    };
  }

  if (depth >= MAX_DEPTH) {
    return '[Truncated]';
  }

  if (Array.isArray(value)) {
    return value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((item) => redactInternal(item, depth + 1, seen));
  }

  if (typeof value === 'object') {
    if (seen.has(value)) {
      return '[Circular]';
    }
    seen.add(value);
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      output[key] = SENSITIVE_KEY.test(key) ? REDACTED : redactInternal(entry, depth + 1, seen);
    }
    seen.delete(value);
    return output;
  }

  return String(value);
}
