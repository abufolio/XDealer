import type { CompanyStatus } from '../../lib/api/contracts';
import type { ApiError } from '../../lib/api/errors';
import type { Dictionary } from '../../messages';

export type CompanyStatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'copper';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Validate a dealer company id before a protected request is issued. */
export function isValidCompanyId(value: string | null | undefined): boolean {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

export function companyStatusTone(status: string): CompanyStatusTone {
  switch (status) {
    case 'verified':
      return 'success';
    case 'pending':
      return 'warning';
    case 'rejected':
      return 'danger';
    case 'suspended':
      return 'copper';
    default:
      return 'neutral';
  }
}

export function companyStatusLabel(status: string, dict: Dictionary['admin']): string {
  switch (status) {
    case 'pending':
      return dict.statusPending;
    case 'verified':
      return dict.statusVerified;
    case 'rejected':
      return dict.statusRejected;
    case 'suspended':
      return dict.statusSuspended;
    case 'inactive':
      return dict.statusInactive;
    default:
      return status;
  }
}

export function isRateLimitedError(
  error: Pick<ApiError, 'status' | 'code'>,
): boolean {
  return (
    error.status === 429 ||
    error.code === 'RATE_LIMITED' ||
    error.code === 'TOO_MANY_REQUESTS'
  );
}

/** Valid moderation transitions mirror the backend state machine. */
export const MODERATION_ACTIONS_BY_STATUS: Record<
  CompanyStatus,
  readonly ('approve' | 'reject' | 'suspend' | 'restore' | 'reconsider')[]
> = {
  pending: ['approve', 'reject'],
  verified: ['suspend'],
  rejected: ['reconsider'],
  suspended: ['restore'],
  inactive: [],
};
