/**
 * Canonical authorization role and permission catalog.
 *
 * This is the single source of truth for system roles, permission codes and
 * role-permission mappings. It contains definitions only: no user IDs and no
 * role assignments.
 */
export const AUTHORIZATION_PERMISSIONS = [
  {
    code: 'analytics:dealer',
    description: 'View own dealer analytics and contact events',
  },
  {
    code: 'catalog:archive',
    description: 'Archive product catalog entries',
  },
  {
    code: 'catalog:create',
    description: 'Create product catalog entries',
  },
  {
    code: 'catalog:read',
    description: 'View products, offers and prices',
  },
  {
    code: 'catalog:update',
    description: 'Update product catalog entries',
  },
  {
    code: 'contact:create',
    description: 'Record contact events',
  },
  {
    code: 'dealer:moderate',
    description: 'Approve, reject, suspend, restore, and reconsider dealer companies',
  },
  {
    code: 'dealer:read',
    description: 'Read authorized dealer company lists and details for moderation review',
  },
  {
    code: 'dealer:staff_manage',
    description: 'Invite and remove company staff',
  },
  {
    code: 'offer:archive',
    description: 'Archive own offers',
  },
  {
    code: 'offer:create',
    description: 'Create own offers',
  },
  {
    code: 'offer:read',
    description: 'Read own offers',
  },
  {
    code: 'offer:update',
    description: 'Update own offers and prices',
  },
  {
    code: 'role:manage',
    description: 'Manage roles and permissions',
  },
  {
    code: 'search:read',
    description: 'Use search and filters',
  },
  {
    code: 'settings:manage',
    description: 'Manage system settings',
  },
] as const;

export type AuthorizationPermissionCode =
  (typeof AUTHORIZATION_PERMISSIONS)[number]['code'];

/**
 * Permissions that belong to platform scope only. They are never valid in a
 * company-scoped role or a company-scoped individual grant, and company-scope
 * resolution must not surface them.
 *
 * `dealer:read` and `dealer:moderate` were added by `ODR-ADMIN-01`; the other
 * entries are the previously documented platform-reserved permissions.
 */
export const PLATFORM_ONLY_PERMISSION_CODES = [
  'settings:manage',
  'role:manage',
  'user:manage',
  'plan:manage',
  'analytics:platform',
  'audit:read',
  'dealer:read',
  'dealer:moderate',
] as const;

export type AuthorizationRoleScope = 'platform' | 'company';

export interface AuthorizationPermissionDefinition {
  readonly code: AuthorizationPermissionCode;
  readonly description: string;
}

export interface AuthorizationRoleDefinition {
  readonly code: string;
  readonly name: string;
  readonly scope: AuthorizationRoleScope;
  readonly permissions: readonly AuthorizationPermissionCode[];
}

export const AUTHORIZATION_ROLES = [
  {
    code: 'super_admin',
    name: 'Super Admin',
    scope: 'platform',
    permissions: ['role:manage', 'settings:manage', 'dealer:read', 'dealer:moderate'],
  },
  {
    code: 'catalog_moderator',
    name: 'Platform Catalog Moderator',
    scope: 'platform',
    permissions: [
      'catalog:read',
      'catalog:create',
      'catalog:update',
      'catalog:archive',
    ],
  },
  {
    code: 'dealer_moderator',
    name: 'Platform Dealer Moderator',
    scope: 'platform',
    permissions: ['dealer:read', 'dealer:moderate'],
  },
  {
    code: 'dealer_owner',
    name: 'Dealer Owner',
    scope: 'company',
    permissions: [
      'catalog:read',
      'offer:read',
      'offer:create',
      'offer:update',
      'offer:archive',
      'dealer:staff_manage',
      'analytics:dealer',
    ],
  },
  {
    code: 'store',
    name: 'Store',
    scope: 'company',
    permissions: ['catalog:read', 'search:read', 'contact:create'],
  },
] as const satisfies readonly AuthorizationRoleDefinition[];

export const AUTHORIZATION_CATALOG = {
  roles: AUTHORIZATION_ROLES,
  permissions: AUTHORIZATION_PERMISSIONS,
} as const;
