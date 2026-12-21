import { decodeProtectedHeader, jwtVerify } from 'jose';

import { systemClock, type Clock } from '../common/clock.js';
import { canonicalUuid } from '../common/uuid.js';
import {
  ACCESS_TOKEN_ALG,
  ACCESS_TOKEN_CLOCK_SKEW_SECONDS,
  ACCESS_TOKEN_KID_PATTERN,
  ACCESS_TOKEN_MAX_LENGTH,
  ACCESS_TOKEN_MAX_LIFETIME_SECONDS,
  ACCESS_TOKEN_TYP,
} from './access-token-contract.js';
import type { AccessTokenKeyring } from './access-token-keyring.js';
import type {
  AccessTokenVerifier,
  VerifiedAccessTokenClaims,
} from './access-token-verifier.js';

const REQUIRED_CLAIMS = [
  'iss',
  'exp',
  'aud',
  'sub',
  'client_id',
  'iat',
  'jti',
  'sid',
] as const;

const ALLOWED_CLAIMS = new Set<string>([...REQUIRED_CLAIMS, 'auth_time']);
const HEADER_KEYS = ['alg', 'kid', 'typ'] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTimestamp(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function canonicalUuidClaim(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const canonical = canonicalUuid(value);
  return canonical === value ? canonical : null;
}

/**
 * Production Q-19 access-token verifier.
 *
 * - Ed25519 signature only (`alg: "Ed25519"`), selected key by exact `kid`.
 * - Token type `application/vnd.xdealer.access-token+jwt` only.
 * - Header must contain exactly `alg`, `typ` and `kid`; any other member
 *   (including `jku`, `x5u`, `jwk`, `x5c`, `crit`, `zip`, `b64`) rejects.
 * - Exact configured issuer, audience and client id.
 * - Required claims and types, canonical UUID ids, no extra claims.
 * - Maximum lifetime 900 s and maximum clock skew 60 s.
 *
 * All failures return `null`. No token, key or library detail leaves this class.
 */
export class Ed25519AccessTokenVerifier implements AccessTokenVerifier {
  readonly #keyring: AccessTokenKeyring;
  readonly #clock: Clock;

  constructor(keyring: AccessTokenKeyring, clock: Clock = systemClock) {
    this.#keyring = keyring;
    this.#clock = clock;
  }

  async verify(token: string): Promise<VerifiedAccessTokenClaims | null> {
    try {
      if (!this.#keyring.configured) {
        return null;
      }
      if (
        typeof token !== 'string' ||
        token.length === 0 ||
        token.length > ACCESS_TOKEN_MAX_LENGTH
      ) {
        return null;
      }
      const parts = token.split('.');
      if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
        return null;
      }

      const header = decodeProtectedHeader(token);
      if (!isPlainObject(header)) {
        return null;
      }
      const headerKeys = Object.keys(header);
      if (
        headerKeys.length !== HEADER_KEYS.length ||
        !HEADER_KEYS.every((key) => headerKeys.includes(key))
      ) {
        return null;
      }
      if (
        header['alg'] !== ACCESS_TOKEN_ALG ||
        header['typ'] !== ACCESS_TOKEN_TYP ||
        typeof header['kid'] !== 'string' ||
        !ACCESS_TOKEN_KID_PATTERN.test(header['kid'])
      ) {
        return null;
      }

      const key = this.#keyring.getPublicKey(header['kid']);
      if (key === undefined) {
        return null;
      }

      const now = this.#clock();
      if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
        return null;
      }

      const result = await jwtVerify(token, key, {
        algorithms: [ACCESS_TOKEN_ALG],
        issuer: this.#keyring.issuer,
        audience: this.#keyring.audience,
        typ: ACCESS_TOKEN_TYP,
        clockTolerance: ACCESS_TOKEN_CLOCK_SKEW_SECONDS,
        requiredClaims: [...REQUIRED_CLAIMS],
        currentDate: now,
      });

      const payload = result.payload;
      if (!isPlainObject(payload)) {
        return null;
      }
      for (const claim of Object.keys(payload)) {
        if (!ALLOWED_CLAIMS.has(claim)) {
          return null;
        }
      }

      if (payload['iss'] !== this.#keyring.issuer) {
        return null;
      }
      if (
        typeof payload['aud'] !== 'string' ||
        payload['aud'] !== this.#keyring.audience
      ) {
        return null;
      }
      const sub = canonicalUuidClaim(payload['sub']);
      const sid = canonicalUuidClaim(payload['sid']);
      const jti = canonicalUuidClaim(payload['jti']);
      if (sub === null || sid === null || jti === null) {
        return null;
      }
      if (
        typeof payload['client_id'] !== 'string' ||
        payload['client_id'] !== this.#keyring.clientId
      ) {
        return null;
      }

      const iat = payload['iat'];
      const exp = payload['exp'];
      if (!isTimestamp(iat) || !isTimestamp(exp)) {
        return null;
      }
      if (exp <= iat || exp - iat > ACCESS_TOKEN_MAX_LIFETIME_SECONDS) {
        return null;
      }
      const nowSeconds = Math.floor(now.getTime() / 1000);
      if (
        iat > nowSeconds + ACCESS_TOKEN_CLOCK_SKEW_SECONDS ||
        exp <= iat
      ) {
        return null;
      }

      let authTime: number | undefined;
      if (Object.hasOwn(payload, 'auth_time')) {
        const rawAuthTime = payload['auth_time'];
        if (!isTimestamp(rawAuthTime) || rawAuthTime > nowSeconds + ACCESS_TOKEN_CLOCK_SKEW_SECONDS) {
          return null;
        }
        authTime = rawAuthTime;
      }

      return Object.freeze({
        sub,
        sid,
        iat,
        exp,
        iss: this.#keyring.issuer,
        aud: this.#keyring.audience,
        client_id: this.#keyring.clientId,
        jti,
        ...(authTime === undefined ? {} : { auth_time: authTime }),
      });
    } catch {
      return null;
    }
  }
}
