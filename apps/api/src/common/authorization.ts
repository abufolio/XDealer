import { ForbiddenException } from '@nestjs/common';

/**
 * Explicit authorization contract for privileged service operations.
 *
 * Task 02.48-B2: privileged operations must not treat an `actorId`, a company
 * membership, a role label or any caller-supplied field as authorization.
 * Production wiring registers `PersistedAuthorizationProvider` through the
 * global AuthModule (permission resolution over role permissions and individual
 * grants, AUTHORIZATION.md §4). Missing wiring, denied decisions, malformed
 * decisions and provider errors still fail closed with 403 `AUTH_FORBIDDEN`.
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
 * Return true only when the decision has an own data property `allowed` whose
 * value is exactly `true`.
 *
 * Inherited properties are ignored, an accessor (getter/setter) is denied
 * without being invoked, and a proxy trap that throws while descriptor lookup
 * runs denies the operation. Missing provider, malformed provider, provider
 * exception, malformed decision and denial all produce 403 `AUTH_FORBIDDEN`.
 */
function isAllowedDecision(decision: unknown): boolean {
  if (typeof decision !== 'object' || decision === null) {
    return false;
  }

  let descriptor: PropertyDescriptor | undefined;
  try {
    descriptor = Object.getOwnPropertyDescriptor(decision, 'allowed');
  } catch {
    return false;
  }

  return (
    descriptor !== undefined &&
    Object.hasOwn(descriptor, 'value') &&
    descriptor.value === true
  );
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
  if (provider === undefined || provider === null) {
    throw new ForbiddenException();
  }
  if (typeof provider !== 'object' && typeof provider !== 'function') {
    throw new ForbiddenException();
  }

  let decision: unknown;
  try {
    const authorize = (provider as AuthorizationProvider).authorize;
    if (typeof authorize !== 'function') {
      throw new ForbiddenException();
    }
    decision = await authorize.call(provider, request);
  } catch {
    throw new ForbiddenException();
  }

  if (!isAllowedDecision(decision)) {
    throw new ForbiddenException();
  }
}
