import { describe, expect, it } from 'vitest';

import {
  AUTHORIZATION_CATALOG,
  AUTHORIZATION_PERMISSIONS,
  AUTHORIZATION_ROLES,
} from './authorization-catalog.js';

describe('canonical authorization catalog', () => {
  it('uses unique role and permission codes', () => {
    const roleCodes = AUTHORIZATION_ROLES.map((role) => role.code);
    const permissionCodes = AUTHORIZATION_PERMISSIONS.map((permission) => permission.code);

    expect(new Set(roleCodes).size).toBe(roleCodes.length);
    expect(new Set(permissionCodes).size).toBe(permissionCodes.length);
  });

  it('maps only known permission codes to roles', () => {
    const known = new Set<string>(
      AUTHORIZATION_PERMISSIONS.map((permission) => permission.code),
    );

    for (const role of AUTHORIZATION_ROLES) {
      expect(role.permissions.length).toBeGreaterThan(0);
      expect(new Set(role.permissions).size).toBe(role.permissions.length);
      for (const code of role.permissions) {
        expect(known.has(code)).toBe(true);
      }
    }
  });

  it('defines the approved system roles and the runtime store role', () => {
    expect(AUTHORIZATION_CATALOG.roles).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'super_admin', scope: 'platform' }),
        expect.objectContaining({ code: 'catalog_moderator', scope: 'platform' }),
        expect.objectContaining({ code: 'dealer_moderator', scope: 'platform' }),
        expect.objectContaining({ code: 'dealer_owner', scope: 'company' }),
        expect.objectContaining({ code: 'store', scope: 'company' }),
      ]),
    );
    const roleCodes: readonly string[] = AUTHORIZATION_ROLES.map((role) => role.code);
    expect(roleCodes).not.toContain('store_user');
  });

  it('covers the approved current journey permissions', () => {
    const codes = AUTHORIZATION_PERMISSIONS.map((permission) => permission.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'catalog:read',
        'catalog:create',
        'catalog:update',
        'catalog:archive',
        'offer:read',
        'offer:create',
        'offer:update',
        'offer:archive',
        'search:read',
        'contact:create',
        'analytics:dealer',
        'dealer:moderate',
        'dealer:staff_manage',
        'role:manage',
        'settings:manage',
      ]),
    );
  });
});
