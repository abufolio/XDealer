/**
 * Company logo URL policy (ODR-ADMIN-13).
 *
 * Pure validation and normalization helpers. No network request, DNS lookup,
 * file download or redirect is made here. The same policy is applied to
 * company create/update input, company read responses, admin read responses
 * and Store Search dealer logo exposure.
 *
 * Fail-closed default: an empty host allowlist permits no logo URL. The policy
 * never trusts a domain implicitly and does not match subdomains.
 */

export const COMPANY_LOGO_URL_MAX_LENGTH = 2048;

/** Injection token for the configured policy. */
export const COMPANY_LOGO_POLICY = Symbol('xdealer.companyLogoPolicy');

export interface CompanyLogoPolicy {
  /** Exact, lower-case hostnames explicitly configured for company logos. */
  readonly allowedHosts: readonly string[];
  /** Production forbids plain http logo URLs. */
  readonly isProduction: boolean;
}

export type CompanyLogoParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string };

/** Fail-closed policy used when no configuration is wired. */
export const EMPTY_COMPANY_LOGO_POLICY: CompanyLogoPolicy = Object.freeze({
  allowedHosts: Object.freeze([]),
  isProduction: true,
});

function ok<T>(value: T): CompanyLogoParseResult<T> {
  return { ok: true, value };
}

function fail<T>(reason: string): CompanyLogoParseResult<T> {
  return { ok: false, reason };
}

const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const HOST_MAX_LENGTH = 253;

function isValidHostname(host: string): boolean {
  if (host.length === 0 || host.length > HOST_MAX_LENGTH || host.endsWith('.')) {
    return false;
  }
  return host.split('.').every((label) => HOST_LABEL.test(label));
}

/**
 * Parse `COMPANY_LOGO_ALLOWED_HOSTS`.
 *
 * - Missing or empty/whitespace input yields an empty allowlist (fail closed,
 *   startup stays valid).
 * - Comma separated entries are trimmed and normalized to lower case.
 * - Wildcards, schemes, paths, ports, credentials, query/fragment and empty
 *   entries are rejected. Duplicates are removed.
 */
export function parseCompanyLogoAllowedHosts(
  raw: string,
): CompanyLogoParseResult<readonly string[]> {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return ok([]);
  }

  const entries = trimmed.split(',').map((entry) => entry.trim());
  if (entries.some((entry) => entry === '')) {
    return fail('must be a comma separated list of hostnames without empty entries');
  }

  const hosts: string[] = [];
  for (const entry of entries) {
    if (entry.includes('*')) {
      return fail('must not contain a wildcard hostname');
    }
    if (
      entry.startsWith('.') ||
      entry.includes('://') ||
      /[/?#@\\:\s]/.test(entry)
    ) {
      return fail('every entry must be a bare hostname without scheme, port, path or credentials');
    }

    const normalized = entry.toLowerCase();
    let parsed: URL;
    try {
      parsed = new URL(`https://${normalized}`);
    } catch {
      return fail('every entry must be a valid hostname');
    }
    if (
      parsed.hostname !== normalized ||
      parsed.port !== '' ||
      parsed.username !== '' ||
      parsed.password !== '' ||
      parsed.pathname !== '/' ||
      parsed.search !== '' ||
      parsed.hash !== ''
    ) {
      return fail('every entry must be a valid hostname without scheme, port, path or credentials');
    }
    if (!isValidHostname(normalized)) {
      return fail('every entry must be a valid hostname');
    }
    if (!hosts.includes(normalized)) {
      hosts.push(normalized);
    }
  }
  return ok(hosts);
}

/**
 * Validate and normalize one logo URL value.
 *
 * `null` is allowed and represents a missing logo. A string must be an
 * absolute http(s) URL without credentials or a non-default port, must use a
 * hostname from the exact allowlist, and must not use plain http in
 * production. Unknown schemes such as `javascript:`, `data:`, `file:` and
 * `blob:` are rejected. The normalized URL string is returned.
 */
export function validateCompanyLogoUrl(
  value: unknown,
  policy: CompanyLogoPolicy,
): CompanyLogoParseResult<string | null> {
  if (value === null) {
    return ok(null);
  }
  if (typeof value !== 'string') {
    return fail('must be a string or null');
  }
  if (value.length === 0 || value.length > COMPANY_LOGO_URL_MAX_LENGTH) {
    return fail(`must be 1 to ${COMPANY_LOGO_URL_MAX_LENGTH} characters`);
  }
  if (value.trim() !== value || /[\s\u0000-\u001f\u007f]/.test(value)) {
    return fail('must not contain whitespace or control characters');
  }
  if (value.startsWith('//')) {
    return fail('must be an absolute URL with a scheme, not protocol-relative');
  }
  if (value.includes('\\')) {
    return fail('must not contain backslashes');
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return fail('must be an absolute URL');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return fail('must use the https or http scheme');
  }
  if (url.username !== '' || url.password !== '') {
    return fail('must not contain credentials');
  }
  if (url.hostname === '' || url.hostname.endsWith('.')) {
    return fail('must contain a valid host');
  }
  if (url.port !== '') {
    return fail('must not use a non-default port');
  }
  if (url.protocol === 'http:' && policy.isProduction) {
    return fail('must use https in production');
  }

  const host = url.hostname.toLowerCase();
  if (!policy.allowedHosts.some((allowed) => allowed.toLowerCase() === host)) {
    return fail('must use an approved logo host');
  }
  return ok(url.toString());
}

/**
 * Safe output projection: any missing, malformed, unapproved or unsafe stored
 * value becomes `null`. A valid approved value is returned normalized.
 */
export function sanitizeCompanyLogoUrl(
  value: unknown,
  policy: CompanyLogoPolicy,
): string | null {
  const result = validateCompanyLogoUrl(value, policy);
  return result.ok ? result.value : null;
}
