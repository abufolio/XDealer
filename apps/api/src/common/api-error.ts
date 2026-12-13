/**
 * The single API error contract.
 *
 * Source: `docs/backend/ERROR_HANDLING.md` §1.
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
 * `details` is optional. A stack trace, a SQL statement, a filesystem path and
 * any secret never enter this body.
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

/**
 * Documented generic codes per status. A feature may send a more specific code
 * (for example `OFFER_DUPLICATE`); until then the filter uses these, and for a
 * status that has no documented generic code it uses `HTTP_<status>`.
 */
const CODE_BY_STATUS: Readonly<Record<number, string>> = {
  400: 'VALIDATION_FAILED',
  401: 'AUTH_INVALID_TOKEN',
  403: 'AUTH_FORBIDDEN',
  404: 'RESOURCE_NOT_FOUND',
  429: 'RATE_LIMITED',
  500: 'INTERNAL_ERROR',
  503: 'DEPENDENCY_UNAVAILABLE',
};

/** Safe fallback messages. They never echo an internal value. */
const MESSAGE_BY_STATUS: Readonly<Record<number, string>> = {
  400: 'Request validation failed.',
  401: 'Authentication is required.',
  403: 'Permission denied.',
  404: 'Resource not found.',
  409: 'The request conflicts with the current state.',
  422: 'The request cannot be processed.',
  429: 'Too many requests.',
  500: 'Internal server error.',
  503: 'Service unavailable.',
};

export const INTERNAL_ERROR_CODE = 'INTERNAL_ERROR';
export const INTERNAL_ERROR_MESSAGE = 'Internal server error.';
export const VALIDATION_ERROR_CODE = 'VALIDATION_FAILED';
export const VALIDATION_ERROR_MESSAGE = 'Request validation failed.';

export function codeForStatus(status: number): string {
  return CODE_BY_STATUS[status] ?? `HTTP_${status}`;
}

export function messageForStatus(status: number): string {
  if (status >= 500) {
    return INTERNAL_ERROR_MESSAGE;
  }
  return MESSAGE_BY_STATUS[status] ?? 'The request failed.';
}

export interface CreateErrorEnvelopeInput {
  readonly status: number;
  readonly message: string;
  readonly requestId: string;
  readonly code?: string;
  readonly details?: readonly ApiErrorDetail[];
  readonly timestamp?: string;
}

export function createErrorEnvelope(input: CreateErrorEnvelopeInput): ApiErrorEnvelope {
  const code = input.code === undefined || input.code === '' ? codeForStatus(input.status) : input.code;
  const body: ApiErrorBody = {
    code,
    message: input.message,
    ...(input.details === undefined || input.details.length === 0
      ? {}
      : { details: input.details }),
    requestId: input.requestId,
    timestamp: input.timestamp ?? new Date().toISOString(),
  };
  return { error: body };
}
