/**
 * Central environment configuration for the API.
 *
 * Source of truth: docs/infrastructure/ENVIRONMENT_VARIABLES.md (core, database,
 * observability). The rules below implement Task 02.4:
 *
 * - Validation runs once during startup, before the HTTP server listens.
 * - Every error names the variable and the reason. Values never appear in an
 *   error, so a password inside a URL cannot reach the logs.
 * - A missing required value never falls back to a default. Only the optional
 *   values declared here have defaults.
 * - Variables that the schema does not declare are ignored. The process
 *   environment also carries PATH, CI and shell variables; the API must not
 *   reject them and must not log them.
 * - No dependency is added for this layer. The checks are plain TypeScript.
 */

import { isIP } from 'node:net';

import ipaddr from 'ipaddr.js';

import { parseCompanyLogoAllowedHosts } from '../common/company-logo-url.js';
import { isValidTelegramWebhookSecretFormat } from '../telegram/telegram-webhook-secret.js';

export type NodeEnv = 'development' | 'test' | 'production';

export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';

export const NODE_ENVS: readonly NodeEnv[] = ['development', 'test', 'production'];

export const LOG_LEVELS: readonly LogLevel[] = [
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent',
];

export const DEFAULT_DATABASE_POOL_SIZE = 10;
export const DEFAULT_LOG_LEVEL: LogLevel = 'info';

/**
 * Local default. A developer machine binds loopback only, so the API is never
 * reachable from the network by accident. A container deployment overrides it
 * with `HOST=0.0.0.0` explicitly.
 */
export const DEFAULT_HOST = '127.0.0.1';

export const MIN_PORT = 1;
export const MAX_PORT = 65535;
export const MIN_DATABASE_POOL_SIZE = 1;
export const MAX_DATABASE_POOL_SIZE = 1000;

const LOOPBACK_HOSTS: readonly string[] = ['localhost', '127.0.0.1', '::1', '[::1]'];

export interface DatabaseConfig {
  readonly url: string;
  readonly shadowUrl: string | undefined;
  readonly poolSize: number;
}

export interface AccessTokenConfig {
  readonly issuer: string | undefined;
  readonly audience: string | undefined;
  readonly clientId: string | undefined;
  readonly signingKid: string | undefined;
  readonly signingKeyFile: string | undefined;
  readonly keyringFile: string | undefined;
}

export interface TrustedProxyConfig {
  /** Trusted proxy IP/CIDR entries (normalized raw strings). Empty means fail-closed (no trust). */
  readonly cidrs: readonly string[];
}

export interface OtpConfig {
  readonly secret: string | undefined;
  readonly keyVersion: number;
  readonly secrets: Readonly<Record<number, string>>;
}

export type OtpRateLimitBackend = 'auto' | 'memory' | 'postgres';

export interface OtpRateLimitConfig {
  /** Selects the runtime limiter implementation. `auto` uses PostgreSQL in production and in-memory elsewhere. */
  readonly backend: OtpRateLimitBackend;
  /** Canonical unpadded Base64URL string that decodes to exactly 32 bytes. */
  readonly hmacKey: string | undefined;
  readonly hmacKeyVersion: number | undefined;
}

export interface OtpDeliveryConfig {
  readonly provider: 'disabled' | 'devsms' | 'fake';
  readonly devsms: {
    readonly apiToken: string | undefined;
    readonly serviceName: string | undefined;
  };
}

export interface TelegramConfig {
  readonly enabled: boolean;
  readonly pollerEnabled: boolean;
  readonly botToken: string | undefined;
  readonly webhookSecret: string | undefined;
  readonly liveTransportEnabled: boolean;
  readonly ownerUserId: number | undefined;
}

export interface AppConfig {
  readonly nodeEnv: NodeEnv;
  readonly isProduction: boolean;
  readonly host: string;
  readonly port: number;
  readonly apiBaseUrl: string;
  readonly webBaseUrl: string;
  readonly corsOrigins: readonly string[];
  /** Exact company logo host allowlist (ODR-ADMIN-13). Empty means fail closed. */
  readonly companyLogoAllowedHosts: readonly string[];
  readonly database: DatabaseConfig;
  readonly accessToken: AccessTokenConfig;
  readonly trustedProxies: TrustedProxyConfig;
  readonly otp: OtpConfig;
  readonly otpRateLimit: OtpRateLimitConfig;
  readonly otpDelivery: OtpDeliveryConfig;
  readonly telegram: TelegramConfig;
  readonly logLevel: LogLevel;
}

export interface ConfigIssue {
  /** Variable name only. Never a value. */
  readonly key: string;
  /** Static explanation of the rule that failed. Never a value. */
  readonly reason: string;
}

export type EnvSource = Readonly<Record<string, string | undefined>>;

/** Safe, value-free summary of the failed rules. */
export function formatConfigIssues(issues: readonly ConfigIssue[]): string {
  const lines = issues.map((issue) => `  - ${issue.key}: ${issue.reason}`);
  return ['Invalid environment configuration:', ...lines].join('\n');
}

export class ConfigValidationError extends Error {
  readonly issues: readonly ConfigIssue[];

  constructor(issues: readonly ConfigIssue[]) {
    super(formatConfigIssues(issues));
    this.name = 'ConfigValidationError';
    this.issues = issues;
  }
}

type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string };

function ok<T>(value: T): ParseResult<T> {
  return { ok: true, value };
}

function fail<T>(reason: string): ParseResult<T> {
  return { ok: false, reason };
}

/**
 * Accepts a plain base-10 integer. A prefix (`4000abc`), a fraction
 * (`4000.5`), whitespace, a sign or a leading zero (`04000`) is rejected.
 */
export function parsePort(raw: string): ParseResult<number> {
  if (!/^[1-9][0-9]*$/.test(raw)) {
    return fail('must be a plain integer between 1 and 65535');
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < MIN_PORT || value > MAX_PORT) {
    return fail(`must be between ${MIN_PORT} and ${MAX_PORT}`);
  }
  return ok(value);
}

function parseCount(raw: string, min: number, max: number): ParseResult<number> {
  if (!/^[1-9][0-9]*$/.test(raw)) {
    return fail(`must be a plain integer between ${min} and ${max}`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    return fail(`must be between ${min} and ${max}`);
  }
  return ok(value);
}

function toUrl(raw: string): URL | undefined {
  try {
    return new URL(raw);
  } catch {
    return undefined;
  }
}

/**
 * Accepts an IP address literal only: a dotted-quad IPv4 address or an IPv6
 * address. A hostname is rejected on purpose. A name would need a DNS lookup
 * with a result the operator cannot see, and `localhost` may resolve to two
 * families. The address is used as given, so the bound interface is exactly
 * the value in the environment.
 */
export function parseHost(raw: string): ParseResult<string> {
  if (isIP(raw) === 0) {
    return fail('must be an IPv4 or IPv6 address literal, not a hostname');
  }
  return ok(raw);
}

/** Absolute http(s) URL without credentials, query or fragment. */
export function parseHttpUrl(raw: string): ParseResult<string> {
  const url = toUrl(raw);
  if (url === undefined) {
    return fail('must be an absolute http(s) URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return fail('must use the http or https scheme');
  }
  if (url.username !== '' || url.password !== '') {
    return fail('must not contain credentials');
  }
  if (url.search !== '' || url.hash !== '') {
    return fail('must not contain a query or a fragment');
  }
  // Normalise: `http://host:4000/` and `http://host:4000` are the same base.
  return ok(url.pathname === '/' ? url.origin : `${url.origin}${url.pathname}`);
}

/** Origin-only list, comma separated. `*` is never accepted. */
export function parseCorsOrigins(
  raw: string,
  isProduction: boolean,
): ParseResult<readonly string[]> {
  const entries = raw.split(',').map((entry) => entry.trim());
  if (entries.some((entry) => entry === '')) {
    return fail('must be a comma separated list of origins without empty entries');
  }

  const origins: string[] = [];
  for (const entry of entries) {
    if (entry === '*') {
      return fail('must not contain a wildcard origin');
    }
    const url = toUrl(entry);
    if (url === undefined) {
      return fail('must be a comma separated list of absolute http(s) origins');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return fail('every origin must use the http or https scheme');
    }
    if (url.username !== '' || url.password !== '') {
      return fail('every origin must not contain credentials');
    }
    if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
      return fail('every entry must be an origin only, without a path');
    }
    if (isProduction && url.protocol !== 'https:') {
      return fail('every origin must use https in production');
    }
    if (!origins.includes(url.origin)) {
      origins.push(url.origin);
    }
  }

  if (origins.length === 0) {
    return fail('must contain at least one origin');
  }
  return ok(origins);
}

/** Parse and validate a comma-separated trusted-proxy IP/CIDR list.
 *
 * - Rejects empty, malformed, wildcard, boolean and named-range entries.
 * - Each entry must be a valid IP address or CIDR using a maintained parser.
 * - A prefix of 0 (whole address space) is rejected.
 * - Exact IP entries are accepted and normalized.
 */
export function parseTrustedProxyCidrs(
  raw: string,
): ParseResult<readonly string[]> {
  const entries = raw.split(',').map((entry) => entry.trim());
  if (entries.some((entry) => entry === '')) {
    return fail('must be a comma separated list without empty entries');
  }

  const cidrs: string[] = [];
  for (const entry of entries) {
    const lower = entry.toLowerCase();
    if (
      lower === '*' ||
      lower === 'true' ||
      lower === 'all' ||
      lower === 'loopback' ||
      lower === 'linklocal' ||
      lower === 'uniquelocal' ||
      entry.includes('*')
    ) {
      return fail('must not contain a wildcard, boolean or named range');
    }

    if (entry.includes('/')) {
      let parsed: [ipaddr.IPv4 | ipaddr.IPv6, number];
      try {
        parsed = ipaddr.parseCIDR(entry);
      } catch {
        return fail('must be a valid IP address or CIDR');
      }
      const [addr, prefix] = parsed;
      const max = addr.kind() === 'ipv6' ? 128 : 32;
      if (!Number.isInteger(prefix) || prefix <= 0 || prefix > max) {
        return fail('must use a prefix length between 1 and the address width');
      }
      const addrText = addr.toString();
      if (addrText === '0.0.0.0' || addrText === '::') {
        return fail('must not use an unspecified address');
      }
      const normalized = `${addrText}/${prefix}`;
      if (!cidrs.includes(normalized)) {
        cidrs.push(normalized);
      }
    } else {
      if (!ipaddr.isValid(entry)) {
        return fail('must be a valid IP address or CIDR');
      }
      let addr: ipaddr.IPv4 | ipaddr.IPv6;
      try {
        addr = ipaddr.process(entry);
      } catch {
        return fail('must be a valid IP address or CIDR');
      }
      const addrText = addr.toString();
      if (addrText === '0.0.0.0' || addrText === '::') {
        return fail('must not use an unspecified address');
      }
      if (!cidrs.includes(addrText)) {
        cidrs.push(addrText);
      }
    }
  }

  if (cidrs.length === 0) {
    return fail('must contain at least one entry');
  }
  return ok(cidrs);
}

/** A PostgreSQL connection URL. The database and its password are not opened here. */
export function parsePostgresUrl(raw: string): ParseResult<string> {
  const url = toUrl(raw);
  if (url === undefined) {
    return fail('must be an absolute postgresql:// URL');
  }
  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    return fail('must use the postgresql or postgres scheme');
  }
  if (url.hostname === '') {
    return fail('must contain a host');
  }
  if (url.pathname === '' || url.pathname === '/') {
    return fail('must contain a database name');
  }
  return ok(raw);
}

const ACCESS_TOKEN_CLIENT_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
const ACCESS_TOKEN_KID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const TELEGRAM_BOT_TOKEN_PATTERN = /^[1-9][0-9]{0,19}:[A-Za-z0-9_-]{35}$/;
const ACCESS_TOKEN_FILE_MAX_LENGTH = 4096;

function parseAccessTokenIdentifier(
  raw: string,
  pattern: RegExp,
  label: string,
): ParseResult<string> {
  if (!pattern.test(raw)) {
    return fail(`must be a ${label} of 1 to 128 characters from letters, digits, '.', '_', ':' or '-'`);
  }
  return ok(raw);
}

function parseAccessTokenAudience(raw: string): ParseResult<string> {
  if (raw.trim() !== raw || raw.length === 0 || raw.length > 255 || /\s/.test(raw)) {
    return fail('must be a single string between 1 and 255 characters without whitespace');
  }
  return ok(raw);
}

function parseAccessTokenFile(raw: string): ParseResult<string> {
  if (raw.includes('\0') || raw.length > ACCESS_TOKEN_FILE_MAX_LENGTH) {
    return fail('must be a file path without NUL bytes and at most 4096 characters');
  }
  return ok(raw);
}

/** Canonical unpadded Base64URL for exactly 32 random bytes. */
export function parseOtpRateLimitHmacKey(raw: string): ParseResult<string> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(raw)) {
    return fail('must be canonical unpadded Base64URL encoding of exactly 32 bytes');
  }
  const decoded = Buffer.from(raw, 'base64url');
  if (decoded.length !== 32 || decoded.toString('base64url') !== raw) {
    return fail('must be canonical unpadded Base64URL encoding of exactly 32 bytes');
  }
  return ok(raw);
}

function isLoopbackUrl(raw: string): boolean {
  const url = toUrl(raw);
  return url !== undefined && LOOPBACK_HOSTS.includes(url.hostname);
}

function readRequired(
  source: EnvSource,
  key: string,
  add: (issue: ConfigIssue) => void,
): string | undefined {
  const raw = source[key];
  if (raw === undefined) {
    add({ key, reason: 'is required but not set' });
    return undefined;
  }
  if (raw.trim() === '') {
    add({ key, reason: 'must not be empty' });
    return undefined;
  }
  return raw;
}

function readOptional(
  source: EnvSource,
  key: string,
  add: (issue: ConfigIssue) => void,
): string | undefined {
  const raw = source[key];
  if (raw === undefined) {
    return undefined;
  }
  if (raw.trim() === '') {
    add({ key, reason: 'must not be empty when set' });
    return undefined;
  }
  return raw;
}

/** Validate a whole environment. Throws on the first pass that finds any issue. */
export function validateConfig(source: EnvSource): AppConfig {
  const issues: ConfigIssue[] = [];
  const add = (issue: ConfigIssue): void => {
    issues.push(issue);
  };

  const rawNodeEnv = readRequired(source, 'NODE_ENV', add);
  let nodeEnv: NodeEnv = 'development';
  if (rawNodeEnv !== undefined) {
    if ((NODE_ENVS as readonly string[]).includes(rawNodeEnv)) {
      nodeEnv = rawNodeEnv as NodeEnv;
    } else {
      add({ key: 'NODE_ENV', reason: `must be one of ${NODE_ENVS.join(', ')}` });
    }
  }
  const isProduction = nodeEnv === 'production';

  let host = DEFAULT_HOST;
  const rawHost = readOptional(source, 'HOST', add);
  if (rawHost !== undefined) {
    const parsed = parseHost(rawHost);
    if (parsed.ok) {
      host = parsed.value;
    } else {
      add({ key: 'HOST', reason: parsed.reason });
    }
  }

  let port = 0;
  const rawPort = readRequired(source, 'PORT', add);
  if (rawPort !== undefined) {
    const parsed = parsePort(rawPort);
    if (parsed.ok) {
      port = parsed.value;
    } else {
      add({ key: 'PORT', reason: parsed.reason });
    }
  }

  let apiBaseUrl = '';
  const rawApiBaseUrl = readRequired(source, 'API_BASE_URL', add);
  if (rawApiBaseUrl !== undefined) {
    const parsed = parseHttpUrl(rawApiBaseUrl);
    if (parsed.ok) {
      apiBaseUrl = parsed.value;
      if (isProduction && !apiBaseUrl.startsWith('https://')) {
        add({ key: 'API_BASE_URL', reason: 'must use https in production' });
      }
    } else {
      add({ key: 'API_BASE_URL', reason: parsed.reason });
    }
  }

  let webBaseUrl = '';
  const rawWebBaseUrl = readRequired(source, 'WEB_BASE_URL', add);
  if (rawWebBaseUrl !== undefined) {
    const parsed = parseHttpUrl(rawWebBaseUrl);
    if (parsed.ok) {
      webBaseUrl = parsed.value;
      if (isProduction && !webBaseUrl.startsWith('https://')) {
        add({ key: 'WEB_BASE_URL', reason: 'must use https in production' });
      }
    } else {
      add({ key: 'WEB_BASE_URL', reason: parsed.reason });
    }
  }

  let corsOrigins: readonly string[] = [];
  const rawCorsOrigins = readRequired(source, 'CORS_ORIGINS', add);
  if (rawCorsOrigins !== undefined) {
    const parsed = parseCorsOrigins(rawCorsOrigins, isProduction);
    if (parsed.ok) {
      corsOrigins = parsed.value;
    } else {
      add({ key: 'CORS_ORIGINS', reason: parsed.reason });
    }
  }

  let companyLogoAllowedHosts: readonly string[] = [];
  const rawCompanyLogoAllowedHosts = source['COMPANY_LOGO_ALLOWED_HOSTS'];
  if (rawCompanyLogoAllowedHosts !== undefined) {
    const parsed = parseCompanyLogoAllowedHosts(rawCompanyLogoAllowedHosts);
    if (parsed.ok) {
      companyLogoAllowedHosts = parsed.value;
    } else {
      add({ key: 'COMPANY_LOGO_ALLOWED_HOSTS', reason: parsed.reason });
    }
  }

  let databaseUrl = '';
  const rawDatabaseUrl = readRequired(source, 'DATABASE_URL', add);
  if (rawDatabaseUrl !== undefined) {
    const parsed = parsePostgresUrl(rawDatabaseUrl);
    if (parsed.ok) {
      databaseUrl = parsed.value;
      if (isProduction && isLoopbackUrl(databaseUrl)) {
        add({ key: 'DATABASE_URL', reason: 'must not point to a loopback host in production' });
      }
    } else {
      add({ key: 'DATABASE_URL', reason: parsed.reason });
    }
  }

  let shadowUrl: string | undefined;
  const rawShadowUrl = readOptional(source, 'SHADOW_DATABASE_URL', add);
  if (rawShadowUrl !== undefined) {
    const parsed = parsePostgresUrl(rawShadowUrl);
    if (parsed.ok) {
      shadowUrl = parsed.value;
      if (databaseUrl !== '' && shadowUrl === databaseUrl) {
        add({ key: 'SHADOW_DATABASE_URL', reason: 'must differ from DATABASE_URL' });
      }
    } else {
      add({ key: 'SHADOW_DATABASE_URL', reason: parsed.reason });
    }
  }

  let poolSize = DEFAULT_DATABASE_POOL_SIZE;
  const rawPoolSize = readOptional(source, 'DATABASE_POOL_SIZE', add);
  if (rawPoolSize !== undefined) {
    const parsed = parseCount(rawPoolSize, MIN_DATABASE_POOL_SIZE, MAX_DATABASE_POOL_SIZE);
    if (parsed.ok) {
      poolSize = parsed.value;
    } else {
      add({ key: 'DATABASE_POOL_SIZE', reason: parsed.reason });
    }
  }

  let logLevel: LogLevel = DEFAULT_LOG_LEVEL;
  const rawLogLevel = readOptional(source, 'LOG_LEVEL', add);
  if (rawLogLevel !== undefined) {
    if ((LOG_LEVELS as readonly string[]).includes(rawLogLevel)) {
      logLevel = rawLogLevel as LogLevel;
    } else {
      add({ key: 'LOG_LEVEL', reason: `must be one of ${LOG_LEVELS.join(', ')}` });
    }
  }

  const trustedProxyAliasKeys = ['TRUSTED_PROXY_CIDRS', 'TRUST_PROXY', 'TRUSTED_PROXIES'] as const;
  const presentTrustedProxy = trustedProxyAliasKeys
    .map((key) => ({ key, value: source[key] }))
    .filter((entry) => entry.value !== undefined);

  let trustedProxyCidrs: readonly string[] = [];
  if (presentTrustedProxy.length > 0) {
    const distinctValues = new Set(presentTrustedProxy.map((entry) => entry.value));
    if (distinctValues.size > 1) {
      add({
        key: 'TRUSTED_PROXY_CIDRS',
        reason: 'conflicting values across trusted-proxy aliases',
      });
    } else {
      const rawValue = presentTrustedProxy[0]?.value;
      if (rawValue !== undefined) {
        const trimmed = rawValue.trim();
        if (trimmed === '') {
          add({ key: presentTrustedProxy[0]!.key, reason: 'must not be empty when set' });
        } else {
          const parsed = parseTrustedProxyCidrs(trimmed);
          if (parsed.ok) {
            trustedProxyCidrs = parsed.value;
          } else {
            add({ key: presentTrustedProxy[0]!.key, reason: parsed.reason });
          }
        }
      }
    }
  }

  if (isProduction && trustedProxyCidrs.length === 0 && presentTrustedProxy.length === 0) {
    add({
      key: 'TRUSTED_PROXY_CIDRS',
      reason: 'is required in production',
    });
  }


  const accessTokenKeys = [
    'ACCESS_TOKEN_ISSUER',
    'ACCESS_TOKEN_AUDIENCE',
    'ACCESS_TOKEN_CLIENT_ID',
    'ACCESS_TOKEN_SIGNING_KID',
    'ACCESS_TOKEN_SIGNING_KEY_FILE',
    'ACCESS_TOKEN_KEYRING_FILE',
  ] as const;
  const rawAccessToken: Record<(typeof accessTokenKeys)[number], string | undefined> = {
    ACCESS_TOKEN_ISSUER: readOptional(source, 'ACCESS_TOKEN_ISSUER', add),
    ACCESS_TOKEN_AUDIENCE: readOptional(source, 'ACCESS_TOKEN_AUDIENCE', add),
    ACCESS_TOKEN_CLIENT_ID: readOptional(source, 'ACCESS_TOKEN_CLIENT_ID', add),
    ACCESS_TOKEN_SIGNING_KID: readOptional(source, 'ACCESS_TOKEN_SIGNING_KID', add),
    ACCESS_TOKEN_SIGNING_KEY_FILE: readOptional(source, 'ACCESS_TOKEN_SIGNING_KEY_FILE', add),
    ACCESS_TOKEN_KEYRING_FILE: readOptional(source, 'ACCESS_TOKEN_KEYRING_FILE', add),
  };
  const accessTokenEnabled = accessTokenKeys.some((key) => rawAccessToken[key] !== undefined);
  if (accessTokenEnabled) {
    for (const key of accessTokenKeys) {
      if (rawAccessToken[key] === undefined && !issues.some((issue) => issue.key === key)) {
        add({ key, reason: 'is required when access-token configuration is enabled' });
      }
    }
  }

  let accessTokenIssuer: string | undefined;
  if (rawAccessToken.ACCESS_TOKEN_ISSUER !== undefined) {
    const rawIssuer = rawAccessToken.ACCESS_TOKEN_ISSUER;
    if (
      rawIssuer.trim() !== rawIssuer ||
      rawIssuer.length === 0 ||
      rawIssuer.length > 255
    ) {
      add({
        key: 'ACCESS_TOKEN_ISSUER',
        reason: 'must be a non-empty string of at most 255 characters without leading or trailing whitespace',
      });
    } else {
      accessTokenIssuer = rawIssuer;
    }
  }

  let accessTokenAudience: string | undefined;
  if (rawAccessToken.ACCESS_TOKEN_AUDIENCE !== undefined) {
    const parsed = parseAccessTokenAudience(rawAccessToken.ACCESS_TOKEN_AUDIENCE);
    if (parsed.ok) {
      accessTokenAudience = parsed.value;
    } else {
      add({ key: 'ACCESS_TOKEN_AUDIENCE', reason: parsed.reason });
    }
  }

  let accessTokenClientId: string | undefined;
  if (rawAccessToken.ACCESS_TOKEN_CLIENT_ID !== undefined) {
    const parsed = parseAccessTokenIdentifier(
      rawAccessToken.ACCESS_TOKEN_CLIENT_ID,
      ACCESS_TOKEN_CLIENT_ID,
      'client id',
    );
    if (parsed.ok) {
      accessTokenClientId = parsed.value;
    } else {
      add({ key: 'ACCESS_TOKEN_CLIENT_ID', reason: parsed.reason });
    }
  }

  let accessTokenSigningKid: string | undefined;
  if (rawAccessToken.ACCESS_TOKEN_SIGNING_KID !== undefined) {
    const parsed = parseAccessTokenIdentifier(
      rawAccessToken.ACCESS_TOKEN_SIGNING_KID,
      ACCESS_TOKEN_KID,
      'key id',
    );
    if (parsed.ok) {
      accessTokenSigningKid = parsed.value;
    } else {
      add({ key: 'ACCESS_TOKEN_SIGNING_KID', reason: parsed.reason });
    }
  }

  let accessTokenSigningKeyFile: string | undefined;
  if (rawAccessToken.ACCESS_TOKEN_SIGNING_KEY_FILE !== undefined) {
    const parsed = parseAccessTokenFile(rawAccessToken.ACCESS_TOKEN_SIGNING_KEY_FILE);
    if (parsed.ok) {
      accessTokenSigningKeyFile = parsed.value;
    } else {
      add({ key: 'ACCESS_TOKEN_SIGNING_KEY_FILE', reason: parsed.reason });
    }
  }

  let accessTokenKeyringFile: string | undefined;
  if (rawAccessToken.ACCESS_TOKEN_KEYRING_FILE !== undefined) {
    const parsed = parseAccessTokenFile(rawAccessToken.ACCESS_TOKEN_KEYRING_FILE);
    if (parsed.ok) {
      accessTokenKeyringFile = parsed.value;
    } else {
      add({ key: 'ACCESS_TOKEN_KEYRING_FILE', reason: parsed.reason });
    }
  }

  let otpSecret: string | undefined;
  const rawOtpSecret = readOptional(source, 'OTP_SECRET', add);
  if (rawOtpSecret !== undefined) {
    if (rawOtpSecret.trim().length < 32) {
      add({ key: 'OTP_SECRET', reason: 'must be at least 32 characters' });
    } else {
      otpSecret = rawOtpSecret;
    }
  }

  let otpKeyVersion = 1;
  const rawOtpKeyVersion = readOptional(source, 'OTP_KEY_VERSION', add);
  if (rawOtpKeyVersion !== undefined) {
    const parsed = Number(rawOtpKeyVersion);
    if (!Number.isInteger(parsed) || parsed < 1) {
      add({ key: 'OTP_KEY_VERSION', reason: 'must be a positive integer' });
    } else {
      otpKeyVersion = parsed;
    }
  }

  const otpSecrets: Record<number, string> = {};
  const rawOtpSecrets = readOptional(source, 'OTP_SECRETS', add);
  if (rawOtpSecrets !== undefined) {
    let parsedSecrets: unknown;
    try {
      parsedSecrets = JSON.parse(rawOtpSecrets);
    } catch {
      add({ key: 'OTP_SECRETS', reason: 'must be valid JSON' });
      parsedSecrets = undefined;
    }
    if (parsedSecrets !== undefined) {
      if (typeof parsedSecrets !== 'object' || parsedSecrets === null || Array.isArray(parsedSecrets)) {
        add({ key: 'OTP_SECRETS', reason: 'must be a JSON object mapping key versions to secrets' });
      } else {
        for (const [key, value] of Object.entries(parsedSecrets as Record<string, unknown>)) {
          const version = Number(key);
          if (!Number.isInteger(version) || version < 1) {
            add({ key: 'OTP_SECRETS', reason: 'keys must be positive integers' });
            continue;
          }
          if (typeof value !== 'string' || value.trim().length < 32) {
            add({ key: 'OTP_SECRETS', reason: 'every secret must be at least 32 characters' });
            continue;
          }
          otpSecrets[version] = value;
        }
      }
    }
  }
  if (otpSecret !== undefined) {
    const existing = otpSecrets[otpKeyVersion];
    if (existing !== undefined && existing !== otpSecret) {
      add({ key: 'OTP_SECRET', reason: 'must match OTP_SECRETS for the current key version' });
    } else {
      otpSecrets[otpKeyVersion] = otpSecret;
    }
  }

  const otpConfigured = rawOtpSecret !== undefined || rawOtpSecrets !== undefined;
  const currentOtpSecret = otpSecrets[otpKeyVersion];
  if (currentOtpSecret === undefined) {
    const missingKey =
      rawOtpSecrets !== undefined && rawOtpSecret === undefined ? 'OTP_SECRETS' : 'OTP_SECRET';
    if (isProduction || otpConfigured) {
      add({
        key: missingKey,
        reason: isProduction
          ? 'is required in production'
          : 'current key version must resolve to a configured secret',
      });
    }
  }

  let otpRateLimitBackend: OtpRateLimitBackend = 'auto';
  const rawOtpRateLimitBackend = readOptional(source, 'OTP_RATE_LIMIT_BACKEND', add);
  if (rawOtpRateLimitBackend !== undefined) {
    if (
      rawOtpRateLimitBackend !== 'auto' &&
      rawOtpRateLimitBackend !== 'memory' &&
      rawOtpRateLimitBackend !== 'postgres'
    ) {
      add({
        key: 'OTP_RATE_LIMIT_BACKEND',
        reason: 'must be one of auto, memory, postgres',
      });
    } else {
      otpRateLimitBackend = rawOtpRateLimitBackend as OtpRateLimitBackend;
    }
  }
  if (isProduction && otpRateLimitBackend === 'memory') {
    add({
      key: 'OTP_RATE_LIMIT_BACKEND',
      reason: 'must be auto or postgres in production',
    });
  }

  let otpRateLimitHmacKey: string | undefined;
  const rawOtpRateLimitHmacKey = readOptional(source, 'OTP_RATE_LIMIT_HMAC_KEY', add);
  if (rawOtpRateLimitHmacKey === undefined) {
    if (isProduction && !issues.some((issue) => issue.key === 'OTP_RATE_LIMIT_HMAC_KEY')) {
      add({ key: 'OTP_RATE_LIMIT_HMAC_KEY', reason: 'is required in production' });
    }
  } else {
    const parsed = parseOtpRateLimitHmacKey(rawOtpRateLimitHmacKey);
    if (parsed.ok) {
      otpRateLimitHmacKey = parsed.value;
    } else {
      add({ key: 'OTP_RATE_LIMIT_HMAC_KEY', reason: parsed.reason });
    }
  }

  let otpRateLimitHmacKeyVersion: number | undefined;
  const rawOtpRateLimitKeyVersion = readOptional(source, 'OTP_RATE_LIMIT_HMAC_KEY_VERSION', add);
  if (rawOtpRateLimitKeyVersion === undefined) {
    if (isProduction) {
      add({ key: 'OTP_RATE_LIMIT_HMAC_KEY_VERSION', reason: 'is required in production' });
    } else if (rawOtpRateLimitHmacKey !== undefined) {
      add({
        key: 'OTP_RATE_LIMIT_HMAC_KEY_VERSION',
        reason: 'is required when OTP_RATE_LIMIT_HMAC_KEY is set',
      });
    }
  } else if (!/^[1-9][0-9]*$/.test(rawOtpRateLimitKeyVersion)) {
    add({
      key: 'OTP_RATE_LIMIT_HMAC_KEY_VERSION',
      reason: 'must be a positive integer between 1 and 32767',
    });
  } else {
    const parsed = Number(rawOtpRateLimitKeyVersion);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 32767) {
      add({
        key: 'OTP_RATE_LIMIT_HMAC_KEY_VERSION',
        reason: 'must be a positive integer between 1 and 32767',
      });
    } else {
      otpRateLimitHmacKeyVersion = parsed;
    }
  }
  if (!isProduction && rawOtpRateLimitKeyVersion !== undefined && rawOtpRateLimitHmacKey === undefined) {
    add({
      key: 'OTP_RATE_LIMIT_HMAC_KEY',
      reason: 'is required when OTP_RATE_LIMIT_HMAC_KEY_VERSION is set',
    });
  }

  let otpDeliveryProvider: 'disabled' | 'devsms' | 'fake' = 'disabled';
  const rawOtpDeliveryProvider = readOptional(source, 'OTP_DELIVERY_PROVIDER', add);
  if (rawOtpDeliveryProvider === undefined) {
    if (isProduction) {
      add({ key: 'OTP_DELIVERY_PROVIDER', reason: 'is required in production' });
    }
  } else if (
    rawOtpDeliveryProvider !== 'disabled' &&
    rawOtpDeliveryProvider !== 'devsms' &&
    rawOtpDeliveryProvider !== 'fake'
  ) {
    add({ key: 'OTP_DELIVERY_PROVIDER', reason: 'must be one of disabled, devsms, fake' });
  } else {
    otpDeliveryProvider = rawOtpDeliveryProvider as 'disabled' | 'devsms' | 'fake';
  }
  if (isProduction && otpDeliveryProvider === 'disabled') {
    add({ key: 'OTP_DELIVERY_PROVIDER', reason: 'must be devsms in production' });
  }
  if (isProduction && otpDeliveryProvider === 'fake') {
    add({ key: 'OTP_DELIVERY_PROVIDER', reason: 'must be devsms in production' });
  }

  let devsmsApiToken: string | undefined;
  const rawDevsmsToken = readOptional(source, 'DEVSMS_API_TOKEN', add);
  if (rawDevsmsToken !== undefined) {
    devsmsApiToken = rawDevsmsToken;
  }

  let devsmsServiceName: string | undefined;
  const rawDevsmsService = readOptional(source, 'DEVSMS_SERVICE_NAME', add);
  if (rawDevsmsService !== undefined) {
    if (rawDevsmsService.trim() !== rawDevsmsService || rawDevsmsService.length === 0 || rawDevsmsService.length > 100) {
      add({ key: 'DEVSMS_SERVICE_NAME', reason: 'must be 1 to 100 characters without leading or trailing whitespace' });
    } else {
      devsmsServiceName = rawDevsmsService;
    }
  }

  if (otpDeliveryProvider === 'devsms') {
    if (devsmsApiToken === undefined) {
      add({ key: 'DEVSMS_API_TOKEN', reason: 'is required when OTP_DELIVERY_PROVIDER is devsms' });
    }
    if (devsmsServiceName === undefined) {
      add({ key: 'DEVSMS_SERVICE_NAME', reason: 'is required when OTP_DELIVERY_PROVIDER is devsms' });
    }
  }
  if (devsmsApiToken !== undefined && otpDeliveryProvider !== 'devsms') {
    add({ key: 'OTP_DELIVERY_PROVIDER', reason: 'must be devsms when DEVSMS_API_TOKEN is set' });
  }
  if (devsmsServiceName !== undefined && otpDeliveryProvider !== 'devsms') {
    add({ key: 'OTP_DELIVERY_PROVIDER', reason: 'must be devsms when DEVSMS_SERVICE_NAME is set' });
  }

  let telegramEnabled = false;
  const rawTelegramEnabled = readOptional(source, 'TELEGRAM_ENABLED', add);
  if (rawTelegramEnabled !== undefined) {
    if (rawTelegramEnabled === 'true') {
      telegramEnabled = true;
    } else if (rawTelegramEnabled === 'false') {
      telegramEnabled = false;
    } else {
      add({ key: 'TELEGRAM_ENABLED', reason: 'must be true or false' });
    }
  }

  let telegramPollerEnabled = false;
  const rawTelegramPollerEnabled = readOptional(source, 'TELEGRAM_POLLER_ENABLED', add);
  if (rawTelegramPollerEnabled !== undefined) {
    if (rawTelegramPollerEnabled === 'true') {
      telegramPollerEnabled = true;
    } else if (rawTelegramPollerEnabled === 'false') {
      telegramPollerEnabled = false;
    } else {
      add({ key: 'TELEGRAM_POLLER_ENABLED', reason: 'must be true or false' });
    }
  }

  let telegramBotToken: string | undefined;
  const rawTelegramBotToken = readOptional(source, 'TELEGRAM_BOT_TOKEN', add);
  if (rawTelegramBotToken !== undefined) {
    if (!TELEGRAM_BOT_TOKEN_PATTERN.test(rawTelegramBotToken)) {
      add({
        key: 'TELEGRAM_BOT_TOKEN',
        reason: 'must be a Telegram Bot API token in numeric-id:35-character format',
      });
    } else {
      telegramBotToken = rawTelegramBotToken;
    }
  }

  let telegramWebhookSecret: string | undefined;
  const rawTelegramWebhookSecret = readOptional(source, 'TELEGRAM_WEBHOOK_SECRET', add);
  if (rawTelegramWebhookSecret !== undefined) {
    if (!isValidTelegramWebhookSecretFormat(rawTelegramWebhookSecret)) {
      add({
        key: 'TELEGRAM_WEBHOOK_SECRET',
        reason: 'must be 1 to 256 characters from letters, digits, underscore or hyphen',
      });
    } else {
      telegramWebhookSecret = rawTelegramWebhookSecret;
    }
  }

  let telegramLiveTransportEnabled = false;
  const rawTelegramLiveTransportEnabled = readOptional(source, 'TELEGRAM_LIVE_TRANSPORT_ENABLED', add);
  if (rawTelegramLiveTransportEnabled !== undefined) {
    if (rawTelegramLiveTransportEnabled === 'true') {
      telegramLiveTransportEnabled = true;
    } else if (rawTelegramLiveTransportEnabled === 'false') {
      telegramLiveTransportEnabled = false;
    } else {
      add({ key: 'TELEGRAM_LIVE_TRANSPORT_ENABLED', reason: 'must be true or false' });
    }
  }

  let telegramOwnerUserId: number | undefined;
  const rawTelegramOwnerUserId = readOptional(source, 'TELEGRAM_OWNER_USER_ID', add);
  if (rawTelegramOwnerUserId !== undefined) {
    if (!/^[1-9][0-9]*$/.test(rawTelegramOwnerUserId)) {
      add({ key: 'TELEGRAM_OWNER_USER_ID', reason: 'must be a positive integer within the Telegram 52-bit range' });
    } else {
      const parsedOwnerUserId = Number(rawTelegramOwnerUserId);
      if (
        !Number.isSafeInteger(parsedOwnerUserId) ||
        parsedOwnerUserId <= 0 ||
        parsedOwnerUserId > 2 ** 52 - 1
      ) {
        add({ key: 'TELEGRAM_OWNER_USER_ID', reason: 'must be a positive integer within the Telegram 52-bit range' });
      } else {
        telegramOwnerUserId = parsedOwnerUserId;
      }
    }
  }

  const botTokenProvided = rawTelegramBotToken !== undefined;
  const webhookSecretProvided = rawTelegramWebhookSecret !== undefined;
  if (telegramEnabled) {
    if (
      !botTokenProvided &&
      !issues.some((issue) => issue.key === 'TELEGRAM_BOT_TOKEN')
    ) {
      add({ key: 'TELEGRAM_BOT_TOKEN', reason: 'is required when TELEGRAM_ENABLED is true' });
    }
    if (
      !webhookSecretProvided &&
      !issues.some((issue) => issue.key === 'TELEGRAM_WEBHOOK_SECRET')
    ) {
      add({ key: 'TELEGRAM_WEBHOOK_SECRET', reason: 'is required when TELEGRAM_ENABLED is true' });
    }
  } else if (botTokenProvided || webhookSecretProvided) {
    if (
      botTokenProvided &&
      !webhookSecretProvided &&
      !issues.some((issue) => issue.key === 'TELEGRAM_WEBHOOK_SECRET')
    ) {
      add({
        key: 'TELEGRAM_WEBHOOK_SECRET',
        reason: 'is required when TELEGRAM_BOT_TOKEN is set',
      });
    }
    if (
      webhookSecretProvided &&
      !botTokenProvided &&
      !issues.some((issue) => issue.key === 'TELEGRAM_BOT_TOKEN')
    ) {
      add({
        key: 'TELEGRAM_BOT_TOKEN',
        reason: 'is required when TELEGRAM_WEBHOOK_SECRET is set',
      });
    }
  }
  if (telegramPollerEnabled && !telegramEnabled) {
    add({
      key: 'TELEGRAM_POLLER_ENABLED',
      reason: 'requires TELEGRAM_ENABLED=true',
    });
  }

  if (telegramLiveTransportEnabled) {
    if (nodeEnv !== 'production') {
      add({
        key: 'TELEGRAM_LIVE_TRANSPORT_ENABLED',
        reason: 'cannot be enabled outside production',
      });
    }
    if (!telegramEnabled) {
      add({
        key: 'TELEGRAM_LIVE_TRANSPORT_ENABLED',
        reason: 'requires TELEGRAM_ENABLED=true',
      });
    }
    if (!telegramPollerEnabled) {
      add({
        key: 'TELEGRAM_LIVE_TRANSPORT_ENABLED',
        reason: 'requires TELEGRAM_POLLER_ENABLED=true',
      });
    }
    if (telegramBotToken === undefined) {
      add({
        key: 'TELEGRAM_LIVE_TRANSPORT_ENABLED',
        reason: 'requires TELEGRAM_BOT_TOKEN',
      });
    }
    if (telegramWebhookSecret === undefined) {
      add({
        key: 'TELEGRAM_LIVE_TRANSPORT_ENABLED',
        reason: 'requires TELEGRAM_WEBHOOK_SECRET',
      });
    }
    if (telegramOwnerUserId === undefined) {
      add({
        key: 'TELEGRAM_OWNER_USER_ID',
        reason: 'is required when TELEGRAM_LIVE_TRANSPORT_ENABLED is true',
      });
    }
  }

  if (
    rawTelegramBotToken !== undefined &&
    rawTelegramWebhookSecret !== undefined &&
    rawTelegramBotToken === rawTelegramWebhookSecret
  ) {
    add({ key: 'TELEGRAM_WEBHOOK_SECRET', reason: 'must differ from TELEGRAM_BOT_TOKEN' });
  }

  if (issues.length > 0) {
    throw new ConfigValidationError(issues);
  }

  return {
    nodeEnv,
    isProduction,
    host,
    port,
    apiBaseUrl,
    webBaseUrl,
    corsOrigins,
    companyLogoAllowedHosts,
    database: { url: databaseUrl, shadowUrl, poolSize },
    accessToken: {
      issuer: accessTokenIssuer,
      audience: accessTokenAudience,
      clientId: accessTokenClientId,
      signingKid: accessTokenSigningKid,
      signingKeyFile: accessTokenSigningKeyFile,
      keyringFile: accessTokenKeyringFile,
    },
    trustedProxies: { cidrs: trustedProxyCidrs },
    otp: { secret: otpSecret, keyVersion: otpKeyVersion, secrets: otpSecrets },
    otpRateLimit: {
      backend: otpRateLimitBackend,
      hmacKey: otpRateLimitHmacKey,
      hmacKeyVersion: otpRateLimitHmacKeyVersion,
    },
    otpDelivery: {
      provider: otpDeliveryProvider,
      devsms: {
        apiToken: devsmsApiToken,
        serviceName: devsmsServiceName,
      },
    },
    telegram: {
      enabled: telegramEnabled,
      pollerEnabled: telegramPollerEnabled,
      botToken: telegramBotToken,
      webhookSecret: telegramWebhookSecret,
      liveTransportEnabled: telegramLiveTransportEnabled,
      ownerUserId: telegramOwnerUserId,
    },
    logLevel,
  };
}

let loadedConfig: AppConfig | undefined;

/**
 * Validate the environment and remember the result for `getConfig()`.
 * Pass a plain object in tests; the default reads `process.env`.
 */
export function loadConfig(source: EnvSource = process.env): AppConfig {
  const config = validateConfig(source);
  loadedConfig = config;
  return config;
}

/** The configuration validated during startup. Throws if startup skipped validation. */
export function getConfig(): AppConfig {
  if (loadedConfig === undefined) {
    throw new Error('Configuration is not loaded. Call loadConfig() before the app starts.');
  }
  return loadedConfig;
}
