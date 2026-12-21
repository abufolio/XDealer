import {
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';

import { canonicalUuid } from './uuid.js';

/**
 * Trusted authenticated principal attached by the real AuthGuard.
 *
 * The request never supplies this value through headers, body or query. The
 * guard attaches it only after cryptographic verification of the access token
 * and validation of the persisted session and user state.
 */
export const AUTH_CONTEXT_KEY = Symbol('xdealer.authContext');

export interface AuthPrincipal {
  /** Canonical lowercase authenticated user id (UUID). */
  readonly userId: string;
  /** Canonical lowercase authenticated session id (UUID). */
  readonly sessionId: string;
}

/** Compatibility alias for controllers that read the authenticated context. */
export type AuthContext = AuthPrincipal;

export interface RequestWithAuthContext {
  [AUTH_CONTEXT_KEY]?: AuthPrincipal;
}

function invalidCredentials(): never {
  throw new UnauthorizedException({ code: 'AUTH_INVALID_TOKEN' });
}

function ownDataProperty(target: object, key: PropertyKey): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  if (descriptor === undefined || !Object.hasOwn(descriptor, 'value')) {
    throw new Error('Missing own data property.');
  }
  return descriptor.value;
}

/** True when the request already carries an auth context property. */
export function hasAuthContext(request: object): boolean {
  try {
    return Object.prototype.hasOwnProperty.call(request, AUTH_CONTEXT_KEY);
  } catch {
    return true;
  }
}

/**
 * Attach the verified principal as a non-enumerable, read-only symbol
 * property. The guard calls this only after all authentication checks pass.
 */
export function attachAuthContext(request: object, principal: AuthPrincipal): void {
  if (hasAuthContext(request)) {
    throw new Error('Authentication context is already attached.');
  }
  Object.defineProperty(request, AUTH_CONTEXT_KEY, {
    value: Object.freeze({
      userId: principal.userId,
      sessionId: principal.sessionId,
    }),
    enumerable: false,
    configurable: false,
    writable: false,
  });
}

/**
 * Read and re-validate the trusted principal from the request.
 *
 * Missing, inherited, accessor-backed or malformed contexts fail closed with
 * 401 `AUTH_INVALID_TOKEN`. A fresh frozen principal is returned so callers
 * cannot mutate or smuggle extra identity fields.
 */
export function requireAuthContext(request: unknown): AuthContext {
  try {
    if (typeof request !== 'object' || request === null) {
      invalidCredentials();
    }
    const context = ownDataProperty(request, AUTH_CONTEXT_KEY);
    if (typeof context !== 'object' || context === null) {
      invalidCredentials();
    }
    const userId = canonicalUuid(ownDataProperty(context, 'userId'));
    const sessionId = canonicalUuid(ownDataProperty(context, 'sessionId'));
    if (userId === null || sessionId === null) {
      invalidCredentials();
    }
    return Object.freeze({ userId, sessionId });
  } catch {
    invalidCredentials();
  }
}

export const CurrentAuth = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthContext => {
    const request: unknown = context.switchToHttp().getRequest();
    return requireAuthContext(request);
  },
);
