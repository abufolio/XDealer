/**
 * Request identifier rules.
 *
 * - The server always creates an id it can trust. Format: `req_` + UUID v4.
 * - A client `X-Request-ID` is accepted only when it is short and made of safe
 *   characters. Anything else (too short, too long, control characters, empty)
 *   is replaced by a new server id. The client value is never echoed blindly
 *   and never used as a log field without a format check.
 */

import { randomUUID } from 'node:crypto';

export const REQUEST_ID_HEADER = 'X-Request-ID';

/** 8 to 64 characters, first character alphanumeric. */
export const CLIENT_REQUEST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{7,63}$/;

export function generateRequestId(): string {
  return `req_${randomUUID()}`;
}

/** Accept a well-formed client id, otherwise create a new one. */
export function resolveRequestId(header: string | string[] | undefined): string {
  if (typeof header === 'string' && CLIENT_REQUEST_ID_PATTERN.test(header)) {
    return header;
  }
  return generateRequestId();
}
