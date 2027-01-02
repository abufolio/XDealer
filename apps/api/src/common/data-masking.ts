/**
 * Conservative masking helpers for admin read DTOs (ODR-ADMIN-04).
 *
 * The public contract exposes only a minimum suffix. Values that are null,
 * empty, too short, or malformed return null so the original value is never
 * echoed. Stored data is never changed. Inputs are treated as read-only.
 */

const PHONE_MIN_DIGITS = 8;
const PHONE_MAX_DIGITS = 15;
const STIR_DIGITS = 9;
const REVEALED_SUFFIX_LENGTH = 2;

function maskDigits(digits: string, prefix: string): string {
  const reveal = digits.slice(-REVEALED_SUFFIX_LENGTH);
  const masked = '*'.repeat(digits.length - REVEALED_SUFFIX_LENGTH);
  return `${prefix}${masked}${reveal}`;
}

/**
 * Mask an E.164 or locally formatted phone number.
 *
 * - null, non-string, empty or whitespace-only input returns null.
 * - Accepted separators are space, hyphen, dot, round and square brackets.
 * - A leading `+` is kept; all other digits except the last two are masked.
 * - 8..15 digits are accepted; a `+` value must start with 1..9.
 * - Short, malformed or out-of-range values return null.
 */
export function maskPhone(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    return null;
  }
  const compact = trimmed.replace(/[\s\-.()[\]/]/g, '');
  const hasPlus = compact.startsWith('+');
  const digits = hasPlus ? compact.slice(1) : compact;
  if (!/^\d+$/.test(digits)) {
    return null;
  }
  if (digits.length < PHONE_MIN_DIGITS || digits.length > PHONE_MAX_DIGITS) {
    return null;
  }
  if (hasPlus && digits.startsWith('0')) {
    return null;
  }
  return maskDigits(digits, hasPlus ? '+' : '');
}

/**
 * Mask a STIR value.
 *
 * - null, non-string, empty or whitespace-only input returns null.
 * - Surrounding whitespace is trimmed; internal characters are not accepted.
 * - Exactly 9 digits are accepted; only the last two digits are revealed.
 * - Short, long or malformed values return null.
 */
export function maskStir(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!new RegExp(`^\\d{${STIR_DIGITS}}$`).test(trimmed)) {
    return null;
  }
  return maskDigits(trimmed, '');
}
