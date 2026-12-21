import { SetMetadata } from '@nestjs/common';

/** Route metadata consumed by the global PermissionsGuard. */
export const REQUIRE_PERMISSION_KEY = Symbol('xdealer.requirePermission');

/** Explicit marker for authenticated routes with no permission contract yet. */
export const AUTHENTICATED_ONLY_KEY = Symbol('xdealer.authenticatedOnly');

export type RoutePermissionOptions =
  | { readonly scope: 'platform' }
  | { readonly scope: 'company'; readonly companyParam: string };

/**
 * Declare the static permission required by a controller or handler.
 *
 * Platform scope maps to `companyId: null`. Company scope resolves its target
 * only from the named, validated route parameter; headers, query parameters
 * and body fields are never used as authorization context.
 *
 * The guard fails closed for missing, malformed or conflicting route metadata.
 */
export function RequirePermission(
  permission: string,
  options: RoutePermissionOptions,
): ReturnType<typeof SetMetadata> {
  const metadata = Object.freeze(
    options.scope === 'company'
      ? { permission, scope: 'company', companyParam: options.companyParam }
      : { permission, scope: 'platform' },
  );
  return SetMetadata(REQUIRE_PERMISSION_KEY, metadata);
}

/**
 * Mark a route as requiring only the trusted authenticated principal.
 *
 * This is an explicit opt-in for routes that have no established permission
 * contract. An unmarked non-public route is denied by PermissionsGuard so a
 * new endpoint cannot silently skip route-level authorization.
 */
export function AuthenticatedOnly(): ReturnType<typeof SetMetadata> {
  return SetMetadata(AUTHENTICATED_ONLY_KEY, true);
}
