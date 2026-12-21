/**
 * Shared UUID validation and canonicalization.
 *
 * PostgreSQL compares UUID values case-insensitively, but JavaScript string
 * comparison is case-sensitive. NestJS `ParseUUIDPipe` accepts mixed-case
 * UUIDs and returns the value unchanged. Services must validate and convert
 * UUID inputs to canonical lowercase form before any comparison, lookup or
 * write.
 *
 * `canonicalUuid` returns `null` for malformed input so callers can map the
 * rejection to their own domain error. It never accepts malformed values.
 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function canonicalUuid(value: unknown): string | null {
  return typeof value === 'string' && UUID_PATTERN.test(value) ? value.toLowerCase() : null;
}
