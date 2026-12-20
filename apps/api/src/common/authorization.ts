import { ForbiddenException } from '@nestjs/common';

/**
 * Explicit authorization contract for privileged service operations.
 *
 * Task 02.48-B2: privileged operations must not treat an `actorId`, a company
 * membership, a role label or any caller-supplied field as authorization.
 * A real authorization provider (permission resolution over role permissions
 * and individual grants, AUTHORIZATION.md §4) is not connected yet, so the
 * production wiring registers no provider and every guarded operation fails
 * closed with 403 `AUTH_FORBIDDEN`.
 *
 * Tests inject an explicit provider as a test double. A provider returns a
 * decision object; a missing provider, a thrown error, a malformed decision or
 * `allowed !== true` all deny the operation.
 *
 * This contract does not decide who holds a permission. In particular, the
 * Q-Identity-07 rule (only a Super Admin may grant individual permissions) and
 * the Q-Identity-08 conflict rules stay open until the auth/permission layer
 * implements and tests them.
 */
export const AUTHORIZATION_PROVIDER = Symbol('xdealer.authorizationProvider');

export interface AuthorizationRequest {
  /** Authenticated actor id (UUID) supplied by the caller. */
  readonly actorUserId: string;
  /** Documented permission code, for example `dealer:staff_manage`. */
  readonly permission: string;
  /** Target company scope, or null for platform-scoped operations. */
  readonly companyId: string | null;
}

export interface AuthorizationDecision {
  readonly allowed: boolean;
}

export interface AuthorizationProvider {
  authorize(
    request: AuthorizationRequest,
  ): AuthorizationDecision | Promise<AuthorizationDecision>;
}

/**
 * Fail-closed authorization gate.
 *
 * Throws 403 when authorization is not configured, cannot be verified, or is
 * denied. Never treats absence of a provider as allowed.
 */
export async function requireAuthorization(
  provider: AuthorizationProvider | null | undefined,
  request: AuthorizationRequest,
): Promise<void> {
  if (
    provider === undefined ||
    provider === null ||
    typeof provider.authorize !== 'function'
  ) {
    throw new ForbiddenException();
  }

  let decision: AuthorizationDecision;
  try {
    decision = await provider.authorize(request);
  } catch {
    throw new ForbiddenException();
  }

  if (
    decision === null ||
    typeof decision !== 'object' ||
    decision.allowed !== true
  ) {
    throw new ForbiddenException();
  }
}
