import type { Locale } from '../locale/types';
import { getDictionary } from '../../messages';
import type { ApiError } from './errors';

/**
 * Select localized UI copy from an API error code (and status as a fallback).
 * Server exception text is never returned to the UI. Unknown codes use a
 * localized status-based message or the generic API error copy.
 */
export function getLocalizedApiErrorMessage(
  error: Pick<ApiError, 'code' | 'status'>,
  locale: Locale,
): string {
  const messages = getDictionary(locale).apiErrors;

  switch (error.code) {
    case 'NETWORK_ERROR':
      return messages.network;
    case 'INVALID_RESPONSE':
      return messages.invalidResponse;
    case 'AUTH_REFRESH_REUSE':
      return messages.refreshReuse;
    case 'AUTH_INVALID_TOKEN':
    case 'AUTH_SESSION_EXPIRED':
    case 'AUTH_SESSION_REVOKED':
      return messages.sessionExpired;
    case 'AUTH_REQUIRED':
    case 'UNAUTHENTICATED':
    case 'AUTH_UNAUTHORIZED':
      return messages.unauthorized;
    case 'AUTH_INVALID_OTP':
      return messages.invalidOtp;
    case 'AUTH_OTP_EXPIRED':
      return messages.otpExpired;
    case 'AUTH_TOO_MANY_ATTEMPTS':
      return messages.tooManyAttempts;
    case 'OTP_RATE_LIMIT_BACKEND_UNAVAILABLE':
    case 'OTP_NOT_CONFIGURED':
      return messages.otpUnavailable;
    case 'PAGINATION_TOO_DEEP':
      return messages.paginationTooDeep;
    case 'DEPENDENCY_UNAVAILABLE':
    case 'SERVICE_UNAVAILABLE':
      return messages.serviceUnavailable;
    case 'VALIDATION_ERROR':
    case 'VALIDATION_FAILED':
      return messages.validation;
    case 'FORBIDDEN':
    case 'AUTH_FORBIDDEN':
    case 'PERMISSION_DENIED':
      return messages.forbidden;
    case 'NOT_FOUND':
    case 'RESOURCE_NOT_FOUND':
      return messages.notFound;
    case 'CONFLICT':
      return messages.conflict;
    case 'RATE_LIMITED':
    case 'CONTACT_RATE_LIMITED':
    case 'TOO_MANY_REQUESTS':
      return messages.rateLimited;
    default:
      break;
  }

  if (error.status === 400 || error.status === 422) {
    return messages.validation;
  }
  if (error.status === 401) {
    return messages.sessionExpired;
  }
  if (error.status === 403) {
    return messages.forbidden;
  }
  if (error.status === 404) {
    return messages.notFound;
  }
  if (error.status === 409) {
    return messages.conflict;
  }
  if (error.status === 429) {
    return messages.rateLimited;
  }
  if (error.status === 503) {
    return messages.serviceUnavailable;
  }
  if (error.status >= 500) {
    return messages.server;
  }
  return messages.generic;
}
