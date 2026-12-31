/**
 * Redaction for logs.
 *
 * Two layers protect a log line:
 *
 * - A key that looks sensitive (`password`, `token`, `authorization`,
 *   `initData`, ...) is replaced as a whole, so its value never reaches the
 *   stream.
 * - Every string is scrubbed for embedded credentials: bearer tokens, JWTs,
 *   Telegram bot tokens, URL user:password pairs, `key=value` pairs,
 *   JSON-style `"key":"value"` pairs and Telegram `initData` hash signatures.
 *
 * Redaction runs before pino, so the pino stream never sees a raw secret.
 * If redaction cannot finish, the value fails closed to `[REDACTION_FAILED]`.
 * The raw value is never returned.
 */

export const REDACTED = '[REDACTED]';
export const REDACTION_FAILED = '[REDACTION_FAILED]';

/**
 * Key names whose values are always replaced. Matching is case-insensitive
 * and covers separator variants, so `initData`, `init_data`, `init-data` and
 * `x-init-data` all match.
 */
const SENSITIVE_KEY =
  /(?:pass(?:word|wd)?|secret|token|authorization|cookie|otp|api[_-]?key|access[_-]?key|credential|private[_-]?key|session[_-]?(?:id|secret|key|token)|signing[_-]?key|init[_-]?data|tg[_-]?web[_-]?app[_-]?data|web[_-]?app[_-]?data|jwt|bearer)/i;

/** Key names used by free-text `key=value` and `"key":"value"` scrubbing. */
const SCRUBBED_KEY_SOURCE =
  'pass(?:word|wd)?|secret|token|otp|api[_-]?key|access[_-]?key|credential|session[_-]?(?:id|secret|key|token)|signing[_-]?key|init[_-]?data|tg[_-]?web[_-]?app[_-]?data|web[_-]?app[_-]?data|jwt';

const FREE_TEXT_ASSIGNMENT = new RegExp(
  String.raw`((?:\b(?:${SCRUBBED_KEY_SOURCE}))\s*=\s*)(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^&\s,;"']+)`,
  'gi',
);

/**
 * Telegram initData keys whose free-text value can be a raw query string.
 * `tgWebAppData` is the Telegram launch URL parameter name for `initData`.
 */
const TELEGRAM_INIT_DATA_KEY_SOURCE =
  'init[_-]?data|tg[_-]?web[_-]?app[_-]?data|web[_-]?app[_-]?data';

/**
 * Fields that belong to a Telegram initData query string.
 * Keep this list synchronized with Telegram's WebAppInitData specification:
 * query_id, user, receiver, chat, auth_date, hash, signature, chat_instance,
 * chat_type, start_param, can_send_after, chat_join_request_query_id.
 */
const TELEGRAM_INIT_DATA_PARAM_SOURCE =
  'query_id|user|receiver|chat|chat_join_request_query_id|auth_date|hash|signature|chat_instance|chat_type|start_param|can_send_after';

/**
 * A raw initData value is itself a query string (`query_id=...&user=...&hash=...`).
 * The generic `key=value` rule stops at the first `&`, so it would leave the
 * later initData fields in the log. This rule consumes the whole Telegram
 * parameter sequence and stops before an unrelated parameter or whitespace.
 */
const TELEGRAM_INIT_DATA_ASSIGNMENT = new RegExp(
  String.raw`((?:\b(?:${TELEGRAM_INIT_DATA_KEY_SOURCE}))\s*=\s*)(?:(?:${TELEGRAM_INIT_DATA_PARAM_SOURCE})=[^&\s,;"']*)(?:&(?:${TELEGRAM_INIT_DATA_PARAM_SOURCE})=[^&\s,;"']*)*`,
  'gi',
);

const JSON_STYLE_ASSIGNMENT = new RegExp(
  String.raw`((["']?(?:${SCRUBBED_KEY_SOURCE})["']?\s*:\s*))(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^,}\]\s]+)`,
  'gi',
);

/**
 * Telegram bot tokens in free text and Bot API URLs.
 *
 * The accepted token format is `numeric-id:35 secret characters`, where the
 * id is 1 to 20 digits starting with a non-zero digit and the secret uses
 * `A-Z a-z 0-9 _ -`. The secret may end with `-` or `_`, so a trailing word
 * boundary alone is not sufficient. The match allows an optional `bot` URL
 * path prefix, which is how Bot API and file API URLs carry the token.
 * The secret part is greedy so a longer token-like run is redacted as a
 * whole instead of leaving a credential fragment behind.
 */
// Accept URL-encoded delimiters. A greedy run can absorb a following
// token's numeric id, so consume consecutive secret segments as well.
const TELEGRAM_BOT_TOKEN =
  /(?:(?<![0-9A-Za-z_])|(?<=%[0-9a-f]{2})|(?<=\bbot)|(?<=%2fbot))[1-9][0-9]{0,19}(?:(?::|%3a)(?:[A-Za-z0-9_-]|%2d|%5f){35,})+/gi;

const MAX_DEPTH = 6;
const MAX_ARRAY_ITEMS = 20;
const MAX_STRING_LENGTH = 2000;

/** Replace credentials embedded in free text. */
export function redactString(value: string): string {
  // Scan only a bounded prefix. Look past the cut by one maximum
  // credential (20 digits, encoded colon, 35 encoded characters). Never emit
  // lookahead text, even when earlier replacements shorten the string.
  let end = MAX_STRING_LENGTH;
  if (value.length > end) {
    for (const match of value.slice(0, end + 128).matchAll(TELEGRAM_BOT_TOKEN)) {
      if (match.index < end && match.index + match[0].length > end) {
        end = match.index + match[0].length;
        break;
      }
    }
  }
  const trimmed = value.slice(0, end) + (value.length > MAX_STRING_LENGTH ? '[truncated]' : '');

  // Bearer redaction alone would consume just the numeric id before ':'.
  return trimmed
    .replace(TELEGRAM_BOT_TOKEN, REDACTED)
    .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, `Bearer ${REDACTED}`)
    .replace(/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g, REDACTED)
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]+@/gi, `$1${REDACTED}@`)
    .replace(TELEGRAM_INIT_DATA_ASSIGNMENT, `$1${REDACTED}`)
    .replace(JSON_STYLE_ASSIGNMENT, `$1${REDACTED}`)
    .replace(FREE_TEXT_ASSIGNMENT, `$1${REDACTED}`)
    .replace(/(\b(?:hash|signature)(?:=|%3d))[A-Za-z0-9_-]{16,}/gi, `$1${REDACTED}`);
}

/**
 * Return a copy of `value` that is safe to log. The input is not changed.
 * If redaction fails for any reason, the value fails closed.
 */
export function redactValue(value: unknown): unknown {
  try {
    return redactInternal(value, 0, new WeakSet<object>());
  } catch {
    return REDACTION_FAILED;
  }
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
    return Number.isFinite(value.getTime()) ? value.toISOString() : '[Invalid Date]';
  }

  if (value instanceof Error) {
    const stack = value.stack === undefined ? undefined : redactString(value.stack);
    return {
      name: redactString(value.name),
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
    try {
      for (const [key, entry] of Object.entries(value)) {
        output[key.replace(TELEGRAM_BOT_TOKEN, REDACTED)] = SENSITIVE_KEY.test(key) ? REDACTED : redactInternal(entry, depth + 1, seen);
      }
    } catch {
      // An unreadable property or proxy trap must not leak raw data.
      seen.delete(value);
      return REDACTION_FAILED;
    }
    seen.delete(value);
    return output;
  }

  return String(value);
}
