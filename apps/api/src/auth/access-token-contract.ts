/**
 * Owner-approved Q-19 access-token contract values (approved 2026-12-21).
 *
 * These constants are fixed by the contract. They are not environment knobs:
 * a deployment cannot raise the lifetime or the clock skew by configuration.
 */
export const ACCESS_TOKEN_ALG = 'Ed25519' as const;
export const ACCESS_TOKEN_TYP = 'application/vnd.xdealer.access-token+jwt';
export const ACCESS_TOKEN_TTL_SECONDS = 900;
export const ACCESS_TOKEN_MAX_LIFETIME_SECONDS = 900;
export const ACCESS_TOKEN_CLOCK_SKEW_SECONDS = 60;
export const ACCESS_TOKEN_MAX_LENGTH = 8192;
export const ACCESS_TOKEN_MAX_ISSUER_LENGTH = 255;
export const ACCESS_TOKEN_KID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
