/**
 * Typed errors for the browser API client.
 *
 * Error messages from the API are retained for diagnostics only. UI text is
 * selected from the localized message catalog by error code, never by showing
 * `serverMessage` directly. No tokens, OTPs, or contact destinations are
 * included in an error object.
 */

export interface ApiErrorDetail {
  readonly field: string;
  readonly issue: string;
}

export interface ApiErrorInit {
  readonly status: number;
  readonly code: string;
  readonly serverMessage: string;
  readonly details?: readonly ApiErrorDetail[] | undefined;
  readonly requestId?: string | null | undefined;
  readonly timestamp?: string | null | undefined;
  readonly retryAfterSeconds?: number | null | undefined;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly serverMessage: string;
  readonly details: readonly ApiErrorDetail[];
  readonly requestId: string | null;
  readonly timestamp: string | null;
  readonly retryAfterSeconds: number | null;

  constructor(init: ApiErrorInit) {
    super(init.serverMessage);
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
    this.serverMessage = init.serverMessage;
    this.details = init.details ?? [];
    this.requestId = init.requestId ?? null;
    this.timestamp = init.timestamp ?? null;
    this.retryAfterSeconds = init.retryAfterSeconds ?? null;
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readDetails(value: unknown): ApiErrorDetail[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const details: ApiErrorDetail[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) {
      continue;
    }
    const field = entry['field'];
    const issue = entry['issue'];
    if (typeof field === 'string' && typeof issue === 'string') {
      details.push({ field, issue });
    }
  }
  return details;
}

/**
 * Parse Retry-After in either delay-seconds or HTTP-date form. Returns whole
 * seconds, rounded up, or null when the header is absent or invalid.
 */
export function parseRetryAfter(value: string | null, nowMs: number = Date.now()): number | null {
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    return null;
  }
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isSafeInteger(seconds) ? seconds : null;
  }
  if (/^[+-]/.test(trimmed)) {
    return null;
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isFinite(dateMs)) {
    return null;
  }
  return Math.max(0, Math.ceil((dateMs - nowMs) / 1000));
}

export async function apiErrorFromResponse(response: Response): Promise<ApiError> {
  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    parsed = undefined;
  }

  const envelope = isRecord(parsed) && isRecord(parsed['error']) ? parsed['error'] : undefined;
  const rawCode = envelope?.['code'];
  const rawMessage = envelope?.['message'];
  const rawRequestId = envelope?.['requestId'];
  const rawTimestamp = envelope?.['timestamp'];

  const code =
    typeof rawCode === 'string' && rawCode.length > 0 ? rawCode : `HTTP_${response.status}`;
  const headerRequestId = response.headers.get('x-request-id');

  return new ApiError({
    status: response.status,
    code,
    serverMessage: typeof rawMessage === 'string' ? rawMessage : 'Request failed.',
    details: readDetails(envelope?.['details']),
    requestId:
      typeof rawRequestId === 'string'
        ? rawRequestId
        : headerRequestId !== null
          ? headerRequestId
          : null,
    timestamp: typeof rawTimestamp === 'string' ? rawTimestamp : null,
    retryAfterSeconds: parseRetryAfter(response.headers.get('retry-after')),
  });
}
