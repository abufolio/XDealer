import {
  Inject,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import {
  attachAuthContext,
  hasAuthContext,
  type AuthPrincipal,
} from '../common/auth-context.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { canonicalUuid } from '../common/uuid.js';
import {
  ACCESS_TOKEN_CLOCK_SKEW_SECONDS,
  ACCESS_TOKEN_MAX_LIFETIME_SECONDS,
} from './access-token-contract.js';
import {
  ACCESS_TOKEN_VERIFIER,
  UNCONFIGURED_ACCESS_TOKEN_VERIFIER,
  type AccessTokenVerifier,
} from './access-token-verifier.js';
import { AuthRepository, type SessionIdentityRow } from './auth.repository.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';

const AUTHORIZATION_HEADER = 'authorization';
const BEARER_PATTERN = /^Bearer ([A-Za-z0-9\-._~+/]+=*)$/;
const MAX_TOKEN_LENGTH = 8192;
const MAX_ISSUER_LENGTH = 255;
const MAX_TIMESTAMP_SECONDS = 8_640_000_000_000; // year 2255, keeps integers safe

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

interface VerifiedIdentity {
  readonly sub: string;
  readonly sid: string;
}

/**
 * Production authentication guard.
 *
 * Authentication flow:
 * 1. Public routes marked with `@Public()` bypass authentication.
 * 2. Only the single standard `Authorization: Bearer <token>` header is read.
 *    User ids, roles, company ids and other headers are never trusted.
 * 3. The injected AccessTokenVerifier must accept the token. Without an
 *    approved verifier implementation, every protected request fails closed.
 * 4. Claims are structurally validated and the access token expiry is checked.
 * 5. The persisted session (id + user), revocation, expiry and active user
 *    state are checked before a principal is attached to the request.
 *
 * Every failure produces the same 401 `AUTH_INVALID_TOKEN` response. Tokens
 * and verifier errors are never logged or included in responses.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AuthRepository) private readonly repository: AuthRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    @Optional()
    @Inject(ACCESS_TOKEN_VERIFIER)
    private readonly verifier?: AccessTokenVerifier,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    try {
      if (
        this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
          context.getHandler(),
          context.getClass(),
        ]) === true
      ) {
        return true;
      }

      if (context.getType() !== 'http') {
        invalidCredentials();
      }

      const request: unknown = context.switchToHttp().getRequest();
      if (typeof request !== 'object' || request === null) {
        invalidCredentials();
      }
      if (hasAuthContext(request)) {
        invalidCredentials();
      }

      const token = extractBearerToken(request);
      const verifier = this.verifier ?? UNCONFIGURED_ACCESS_TOKEN_VERIFIER;
      const rawClaims = await verifier.verify(token);
      const now = this.readClock();
      const identity = validateClaims(rawClaims, now);
      const session = await this.repository.findSessionIdentity(identity.sid, identity.sub);
      if (!isActiveSessionForUser(session, identity.sub, identity.sid, now)) {
        invalidCredentials();
      }

      const principal: AuthPrincipal = Object.freeze({
        userId: identity.sub,
        sessionId: identity.sid,
      });
      attachAuthContext(request, principal);
      return true;
    } catch {
      invalidCredentials();
    }
  }

  private readClock(): Date {
    const now = this.clock();
    if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
      invalidCredentials();
    }
    return now;
  }
}

function extractBearerToken(request: unknown): string {
  if (typeof request !== 'object' || request === null) {
    invalidCredentials();
  }
  // Node's IncomingMessage exposes `headers` through an inherited accessor,
  // so the request header bag is read with Reflect.get. The individual
  // authorization header value must still be an own data property of the bag.
  const headers = Reflect.get(request, 'headers');
  if (typeof headers !== 'object' || headers === null || Array.isArray(headers)) {
    invalidCredentials();
  }
  const header = ownDataProperty(headers, AUTHORIZATION_HEADER);
  if (typeof header !== 'string') {
    invalidCredentials();
  }
  const match = BEARER_PATTERN.exec(header);
  const token = match?.[1];
  if (token === undefined || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
    invalidCredentials();
  }
  return token;
}

const ACCESS_TOKEN_REQUIRED_CLAIMS = [
  'iss',
  'exp',
  'aud',
  'sub',
  'client_id',
  'iat',
  'jti',
  'sid',
] as const;
const ACCESS_TOKEN_ALLOWED_CLAIMS = new Set<string>([
  ...ACCESS_TOKEN_REQUIRED_CLAIMS,
  'auth_time',
]);

function validateClaims(claims: unknown, now: Date): VerifiedIdentity {
  if (typeof claims !== 'object' || claims === null || Array.isArray(claims)) {
    invalidCredentials();
  }

  const claimKeys = Object.keys(claims);
  if (
    claimKeys.length < ACCESS_TOKEN_REQUIRED_CLAIMS.length ||
    claimKeys.length > ACCESS_TOKEN_ALLOWED_CLAIMS.size
  ) {
    invalidCredentials();
  }
  for (const key of claimKeys) {
    if (!ACCESS_TOKEN_ALLOWED_CLAIMS.has(key)) {
      invalidCredentials();
    }
  }
  for (const key of ACCESS_TOKEN_REQUIRED_CLAIMS) {
    if (!claimKeys.includes(key)) {
      invalidCredentials();
    }
  }

  const sub = canonicalUuid(ownDataProperty(claims, 'sub'));
  const sid = canonicalUuid(ownDataProperty(claims, 'sid'));
  const jti = canonicalUuid(ownDataProperty(claims, 'jti'));
  if (sub === null || sid === null || jti === null) {
    invalidCredentials();
  }

  const iat = ownDataProperty(claims, 'iat');
  const exp = ownDataProperty(claims, 'exp');
  if (
    typeof iat !== 'number' ||
    typeof exp !== 'number' ||
    !Number.isSafeInteger(iat) ||
    !Number.isSafeInteger(exp) ||
    iat < 0 ||
    exp <= 0 ||
    iat > MAX_TIMESTAMP_SECONDS ||
    exp > MAX_TIMESTAMP_SECONDS ||
    exp <= iat ||
    exp - iat > ACCESS_TOKEN_MAX_LIFETIME_SECONDS
  ) {
    invalidCredentials();
  }

  const iss = ownDataProperty(claims, 'iss');
  if (
    typeof iss !== 'string' ||
    iss.trim().length === 0 ||
    iss.length > MAX_ISSUER_LENGTH
  ) {
    invalidCredentials();
  }

  const aud = ownDataProperty(claims, 'aud');
  if (
    typeof aud !== 'string' ||
    aud.trim().length === 0 ||
    aud.length > MAX_ISSUER_LENGTH
  ) {
    invalidCredentials();
  }

  const clientId = ownDataProperty(claims, 'client_id');
  if (
    typeof clientId !== 'string' ||
    clientId.trim().length === 0 ||
    clientId.length > MAX_ISSUER_LENGTH
  ) {
    invalidCredentials();
  }

  const nowSeconds = Math.floor(now.getTime() / 1000);
  if (
    iat > nowSeconds + ACCESS_TOKEN_CLOCK_SKEW_SECONDS ||
    exp <= nowSeconds - ACCESS_TOKEN_CLOCK_SKEW_SECONDS
  ) {
    invalidCredentials();
  }

  if (Object.prototype.hasOwnProperty.call(claims, 'auth_time')) {
    const authTime = ownDataProperty(claims, 'auth_time');
    if (
      typeof authTime !== 'number' ||
      !Number.isSafeInteger(authTime) ||
      authTime < 0 ||
      authTime > MAX_TIMESTAMP_SECONDS ||
      authTime > nowSeconds + ACCESS_TOKEN_CLOCK_SKEW_SECONDS
    ) {
      invalidCredentials();
    }
  }

  return { sub, sid };
}

function isActiveSessionForUser(
  session: SessionIdentityRow | null,
  userId: string,
  sessionId: string,
  now: Date,
): boolean {
  if (session === null) {
    return false;
  }
  if (session.id !== sessionId || session.userId !== userId) {
    return false;
  }
  if (session.revokedAt !== null) {
    return false;
  }
  if (
    !(session.expiresAt instanceof Date) ||
    !Number.isFinite(session.expiresAt.getTime()) ||
    session.expiresAt.getTime() <= now.getTime()
  ) {
    return false;
  }
  const user = session.user;
  if (typeof user !== 'object' || user === null) {
    return false;
  }
  if (user.id !== userId || user.status !== 'active' || user.deletedAt !== null) {
    return false;
  }
  return true;
}
