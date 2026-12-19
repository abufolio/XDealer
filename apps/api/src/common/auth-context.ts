import {
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';

/**
 * Temporary boundary for the future AuthModule.
 *
 * This file does not authenticate a request and does not create a user
 * identity. It only reads a trusted context that a future AuthGuard must
 * attach after verifying the access token and resolving the session.
 *
 * Until that guard exists, every protected route fails closed with 401
 * `AUTH_INVALID_TOKEN`. A mock context may be attached in tests with
 * `AUTH_CONTEXT_KEY`.
 */
export const AUTH_CONTEXT_KEY = Symbol('xdealer.authContext');

export interface AuthContext {
  /** Authenticated user id (UUID) supplied by the future AuthGuard. */
  readonly userId: string;
}

export interface RequestWithAuthContext {
  [AUTH_CONTEXT_KEY]?: AuthContext;
}

export function requireAuthContext(request: unknown): AuthContext {
  const context =
    typeof request === 'object' && request !== null
      ? (request as RequestWithAuthContext)[AUTH_CONTEXT_KEY]
      : undefined;

  if (
    context === undefined ||
    typeof context.userId !== 'string' ||
    context.userId.trim() === ''
  ) {
    throw new UnauthorizedException({ code: 'AUTH_INVALID_TOKEN' });
  }

  return context;
}

export const CurrentAuth = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthContext => {
    const request: unknown = context.switchToHttp().getRequest();
    return requireAuthContext(request);
  },
);
