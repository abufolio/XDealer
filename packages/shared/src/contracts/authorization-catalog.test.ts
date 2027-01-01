import { describe, expect, it } from 'vitest';

import {
  AUTHORIZATION_CATALOG,
  AUTHORIZATION_PERMISSIONS,
  AUTHORIZATION_ROLES,
  PLATFORM_ONLY_PERMISSION_CODES,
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
        'dealer:read',
        'dealer:staff_manage',
        'role:manage',
        'settings:manage',
      ]),
    );
  });

  it('defines dealer:read and dealer:moderate exactly once each', () => {
    const codes = AUTHORIZATION_PERMISSIONS.map((permission) => permission.code);
    expect(codes.filter((code) => code === 'dealer:read')).toHaveLength(1);
    expect(codes.filter((code) => code === 'dealer:moderate')).toHaveLength(1);
    expect(AUTHORIZATION_PERMISSIONS.find((permission) => permission.code === 'dealer:read'))
      .toEqual({
        code: 'dealer:read',
        description: 'Read authorized dealer company lists and details for moderation review',
      });
  });

  it('implements the approved super_admin and dealer_moderator mappings exactly', () => {
    const permissionsOf = (code: string): readonly string[] | undefined =>
      AUTHORIZATION_ROLES.find((role) => role.code === code)?.permissions;

    expect(permissionsOf('super_admin')).toEqual([
      'role:manage',
      'settings:manage',
      'dealer:read',
      'dealer:moderate',
    ]);
    expect(permissionsOf('dealer_moderator')).toEqual(['dealer:read', 'dealer:moderate']);
  });

  it('preserves unrelated role mappings and keeps dealer permissions out of company roles', () => {
    const roleByCode = (code: string) => AUTHORIZATION_ROLES.find((role) => role.code === code);

    expect(roleByCode('catalog_moderator')?.permissions).toEqual([
      'catalog:read',
      'catalog:create',
      'catalog:update',
      'catalog:archive',
    ]);
    expect(roleByCode('dealer_owner')?.permissions).toEqual([
      'catalog:read',
      'offer:read',
      'offer:create',
      'offer:update',
      'offer:archive',
      'dealer:staff_manage',
      'analytics:dealer',
    ]);
    expect(roleByCode('store')?.permissions).toEqual(['catalog:read', 'search:read', 'contact:create']);

    for (const role of AUTHORIZATION_ROLES.filter((item) => item.scope === 'company')) {
      expect(role.permissions).not.toContain('dealer:read');
      expect(role.permissions).not.toContain('dealer:moderate');
      for (const restricted of PLATFORM_ONLY_PERMISSION_CODES) {
        expect(role.permissions).not.toContain(restricted);
      }
    }
  });

  it('exports the platform-only list with both dealer administration permissions', () => {
    expect(PLATFORM_ONLY_PERMISSION_CODES).toEqual(
      expect.arrayContaining([
        'settings:manage',
        'role:manage',
        'user:manage',
        'plan:manage',
        'analytics:platform',
        'audit:read',
        'dealer:read',
        'dealer:moderate',
      ]),
    );
    expect(PLATFORM_ONLY_PERMISSION_CODES).not.toContain('dealer:staff_manage');
  });
});
