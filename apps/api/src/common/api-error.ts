/**
 * The single API error contract.
 *
 * Source: `docs/backend/ERROR_HANDLING.md` §§1–2.4. Owner decisions
 * `ODR-E01`, `ODR-E02`, `ODR-E03`, `ODR-E04`, `ODR-E05`, `ODR-E07`
 * (approved 2026-12-13).
 *
 *   {
 *     "error": {
 *       "code": "VALIDATION_FAILED",
 *       "message": "Request validation failed.",
 *       "details": [{ "field": "price", "issue": "min" }],
 *       "requestId": "req_...",
 *       "timestamp": "2026-12-03T10:15:30.000Z"
 *     }
 *   }
 *
 * This module is the only place that maps a status onto a default code and a
 * code onto client-visible text. `details` is optional. A stack trace, a SQL
 * statement, a filesystem path, a thrown exception message and any secret
 * never enter this body.
 */

export interface ApiErrorDetail {
  /** DTO field path, for example `address.city`. */
  readonly field: string;
  /** Stable rule name, for example `isString`. Never a validator message. */
  readonly issue: string;
}

export interface ApiErrorBody {
  readonly code: string;
  readonly message: string;
  readonly details?: readonly ApiErrorDetail[];
  readonly requestId: string;
  readonly timestamp: string;
}

export interface ApiErrorEnvelope {
  readonly error: ApiErrorBody;
}

export const INTERNAL_ERROR_CODE = 'INTERNAL_ERROR';
export const INTERNAL_ERROR_MESSAGE = 'Internal server error.';
export const VALIDATION_ERROR_CODE = 'VALIDATION_FAILED';
export const VALIDATION_ERROR_MESSAGE = 'Request validation failed.';
export const BAD_REQUEST_CODE = 'BAD_REQUEST';
export const CONFLICT_CODE = 'CONFLICT';
export const UNPROCESSABLE_ENTITY_CODE = 'UNPROCESSABLE_ENTITY';
export const RESOURCE_NOT_FOUND_CODE = 'RESOURCE_NOT_FOUND';
export const DEPENDENCY_UNAVAILABLE_CODE = 'DEPENDENCY_UNAVAILABLE';
export const SERVICE_UNAVAILABLE_MESSAGE = 'Service unavailable.';
export const NOT_FOUND_MESSAGE = 'Resource not found.';

/**
 * Default code per status (`ERROR_HANDLING.md` §2).
 *
 * 400 (`ODR-E05`), 409 (`ODR-E01`) and 422 (`ODR-E02`) use the approved
 * defaults; the DTO validation path sets `VALIDATION_FAILED` explicitly.
 * A status that is not listed has no documented code, and a feature must send
 * one. `codeForStatus` then yields `HTTP_<status>`, and that marker can appear
 * in a client response: an unmapped 418 currently returns `HTTP_418`. The
 * approved contract rejects the `HTTP_409` and `HTTP_422` placeholders, so this
 * fallback is not a stable, approved client contract.
 */
const CODE_BY_STATUS: Readonly<Record<number, string>> = {
  400: BAD_REQUEST_CODE,
  401: 'AUTH_INVALID_TOKEN',
  403: 'AUTH_FORBIDDEN',
  404: RESOURCE_NOT_FOUND_CODE,
  409: CONFLICT_CODE,
  422: UNPROCESSABLE_ENTITY_CODE,
  429: 'RATE_LIMITED',
  500: INTERNAL_ERROR_CODE,
  503: DEPENDENCY_UNAVAILABLE_CODE,
};

/**
 * Server-managed message catalog (`ODR-E03`, `ODR-E04`).
 *
 * Client-visible text comes from this table only. The catalog lists every code
 * that `ERROR_HANDLING.md` §3 documents. A code that is not listed still keeps
 * its value, but its message falls back to the safe per-status text.
 */
const MESSAGE_BY_CODE: Readonly<Record<string, string>> = {
  // Generic codes.
  [VALIDATION_ERROR_CODE]: VALIDATION_ERROR_MESSAGE,
  [BAD_REQUEST_CODE]: 'Bad request.',
  AUTH_INVALID_TOKEN: 'Authentication is required.',
  AUTH_FORBIDDEN: 'Permission denied.',
  [RESOURCE_NOT_FOUND_CODE]: NOT_FOUND_MESSAGE,
  [CONFLICT_CODE]: 'The request conflicts with the current state.',
  [UNPROCESSABLE_ENTITY_CODE]: 'The request cannot be processed.',
  RATE_LIMITED: 'Too many requests.',
  [INTERNAL_ERROR_CODE]: INTERNAL_ERROR_MESSAGE,
  [DEPENDENCY_UNAVAILABLE_CODE]: SERVICE_UNAVAILABLE_MESSAGE,
  // Feature-specific codes (`ERROR_HANDLING.md` §3).
  AUTH_INVALID_OTP: 'The one-time code is invalid.',
  AUTH_OTP_EXPIRED: 'The one-time code has expired.',
  AUTH_TOO_MANY_ATTEMPTS: 'Too many attempts. Try again later.',
  AUTH_REFRESH_REUSE: 'Your session ended. Sign in again.',
  TELEGRAM_INVALID_INIT_DATA: 'The Telegram data could not be verified.',
  TELEGRAM_LINK_REQUIRED: 'Link your Telegram account first.',
  PRODUCT_BARCODE_EXISTS: 'This barcode is already in use.',
  PRODUCT_MERGE_CONFLICT: 'These products cannot be merged.',
  OFFER_DUPLICATE: 'This offer already exists.',
  OFFER_PRICE_INVALID: 'The price must be greater than zero.',
  OFFER_UNIT_NOT_COMPARABLE: 'These units cannot be compared.',
  PROMOTION_PRICE_NOT_LOWER: 'The promotion price must be lower than the offer price.',
  PROMOTION_DATE_INVALID: 'The promotion end date must be after the start date.',
  IMPORT_ROW_INVALID: 'Some rows are invalid.',
  PLAN_LIMIT_REACHED: 'Your plan limit is reached.',
  SUBSCRIPTION_INACTIVE: 'An active plan is required.',
  SUBSCRIPTION_ALREADY_ACTIVE: 'A subscription is already active.',
};

/** Safe fallback text per status, used when a code has no catalog entry. */
const MESSAGE_BY_STATUS: Readonly<Record<number, string>> = {
  400: 'Bad request.',
  401: 'Authentication is required.',
  403: 'Permission denied.',
  404: NOT_FOUND_MESSAGE,
  409: 'The request conflicts with the current state.',
  422: 'The request cannot be processed.',
  429: 'Too many requests.',
  500: INTERNAL_ERROR_MESSAGE,
  503: SERVICE_UNAVAILABLE_MESSAGE,
};

const FALLBACK_MESSAGE = 'The request failed.';

/**
 * The documented default code for a status. `HTTP_<status>` covers a status
 * that has no documented code. It is a fallback, not an approved client
 * contract: `HTTP_418` can reach a client response today, while the contract
 * rejects the `HTTP_409` and `HTTP_422` placeholders. A feature must still
 * send a documented code for these statuses.
 */
export function codeForStatus(status: number): string {
  return CODE_BY_STATUS[status] ?? `HTTP_${status}`;
}

/**
 * Safe text for a status. A 5xx status never exposes an internal message:
 * 503 and 500 have their documented catalog text, everything else gets the
 * generic 500 text.
 */
export function messageForStatus(status: number): string {
  if (status === 503) {
    return MESSAGE_BY_STATUS[503] ?? SERVICE_UNAVAILABLE_MESSAGE;
  }
  if (status >= 500) {
    return INTERNAL_ERROR_MESSAGE;
  }
  return MESSAGE_BY_STATUS[status] ?? FALLBACK_MESSAGE;
}

/**
 * Safe text for a code. Precedence (`ERROR_HANDLING.md` §2.1):
 * catalog entry for the feature code → per-status default text.
 * A 5xx status always uses its generic text, whatever the code says.
 */
export function messageForCode(code: string, status: number): string {
  if (status >= 500) {
    return messageForStatus(status);
  }
  return MESSAGE_BY_CODE[code] ?? messageForStatus(status);
}

export interface CreateErrorEnvelopeInput {
  readonly status: number;
  /** Catalog text. When omitted, `messageForCode` supplies it. */
  readonly message?: string;
  readonly requestId: string;
  readonly code?: string;
  readonly details?: readonly ApiErrorDetail[];
  readonly timestamp?: string;
}

export function createErrorEnvelope(input: CreateErrorEnvelopeInput): ApiErrorEnvelope {
  const code = input.code === undefined || input.code === '' ? codeForStatus(input.status) : input.code;
  const message =
    input.message === undefined || input.message === ''
      ? messageForCode(code, input.status)
      : input.message;
  const body: ApiErrorBody = {
    code,
    message,
    ...(input.details === undefined || input.details.length === 0
      ? {}
      : { details: input.details }),
    requestId: input.requestId,
    timestamp: input.timestamp ?? new Date().toISOString(),
  };
  return { error: body };
}
