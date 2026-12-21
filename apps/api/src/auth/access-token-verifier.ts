/**
 * Access-token verification boundary.
 *
 * Q-19 was approved on 2026-12-21. The production implementation is
 * `Ed25519AccessTokenVerifier`, bound to this injection token by AuthModule.
 * It verifies Ed25519 tokens with a trusted local keyring and validates the
 * exact issuer, audience, client id, required claims, lifetime and skew.
 *
 * The guard validates the returned claim structure and timestamps, then
 * resolves the persisted session and user before attaching any identity.
 */
export const ACCESS_TOKEN_VERIFIER = Symbol('xdealer.accessTokenVerifier');

export interface VerifiedAccessTokenClaims {
  readonly sub: string;
  readonly sid: string;
  readonly iat: number;
  readonly exp: number;
  readonly iss: string;
  readonly aud: string;
  readonly client_id: string;
  readonly jti: string;
  readonly auth_time?: number;
}

export interface AccessTokenVerifier {
  verify(token: string): VerifiedAccessTokenClaims | null | Promise<VerifiedAccessTokenClaims | null>;
}

/** Fail-closed verifier used only when no trusted keyring is configured. */
export const UNCONFIGURED_ACCESS_TOKEN_VERIFIER: AccessTokenVerifier = Object.freeze({
  verify(): null {
    return null;
  },
});
