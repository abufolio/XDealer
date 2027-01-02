/**
 * Frontend permission model for the XDealer Admin Panel foundation.
 *
 * The backend remains authoritative on every request. These capabilities are
 * derived only from the allowlisted `GET /api/v1/auth/me` response. Roles are
 * never read from JWTs, and one capability never implies another.
 */

export const ADMIN_CAPABILITIES = ['dealer:read', 'dealer:moderate'] as const;

export type AdminCapability = (typeof ADMIN_CAPABILITIES)[number];

export interface AdminProfile {
  readonly id: string;
  readonly capabilities: readonly AdminCapability[];
  readonly canReadDealers: boolean;
  readonly canModerateDealers: boolean;
}

export interface AuthMeResult {
  readonly id: string;
  readonly permissions: readonly string[];
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isAdminCapability(value: string): value is AdminCapability {
  return (ADMIN_CAPABILITIES as readonly string[]).includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validate the minimal `/auth/me` contract and build a fail-closed profile.
 * Unknown permission strings are ignored (never elevated). A malformed id or
 * non-string permission entry rejects the whole response.
 */
export function parseAdminProfile(data: unknown): AdminProfile | null {
  if (!isRecord(data)) {
    return null;
  }
  const id = data['id'];
  const permissions = data['permissions'];
  if (typeof id !== 'string' || !UUID_PATTERN.test(id)) {
    return null;
  }
  if (!Array.isArray(permissions)) {
    return null;
  }
  const capabilities = new Set<AdminCapability>();
  for (const entry of permissions) {
    if (typeof entry !== 'string') {
      return null;
    }
    if (isAdminCapability(entry)) {
      capabilities.add(entry);
    }
  }
  const ordered = ADMIN_CAPABILITIES.filter((capability) => capabilities.has(capability));
  return Object.freeze({
    id,
    capabilities: ordered,
    canReadDealers: capabilities.has('dealer:read'),
    canModerateDealers: capabilities.has('dealer:moderate'),
  });
}

export function hasAnyAdminCapability(profile: AdminProfile): boolean {
  return profile.canReadDealers || profile.canModerateDealers;
}
