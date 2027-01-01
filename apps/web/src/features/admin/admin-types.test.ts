import { describe, expect, it } from 'vitest';

import { hasAnyAdminCapability, parseAdminProfile } from './types';

const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('admin profile parser', () => {
  it('keeps dealer capabilities independent and deduplicated in fixed order', () => {
    const both = parseAdminProfile({
      id: USER_ID,
      permissions: ['dealer:moderate', 'dealer:read', 'dealer:moderate'],
    });
    expect(both).not.toBeNull();
    expect(both?.capabilities).toEqual(['dealer:read', 'dealer:moderate']);
    expect(both?.canReadDealers).toBe(true);
    expect(both?.canModerateDealers).toBe(true);
    expect(both !== null && hasAnyAdminCapability(both)).toBe(true);

    const readOnly = parseAdminProfile({ id: USER_ID, permissions: ['dealer:read'] });
    expect(readOnly?.canReadDealers).toBe(true);
    expect(readOnly?.canModerateDealers).toBe(false);

    const moderateOnly = parseAdminProfile({ id: USER_ID, permissions: ['dealer:moderate'] });
    expect(moderateOnly?.canReadDealers).toBe(false);
    expect(moderateOnly?.canModerateDealers).toBe(true);
  });

  it('ignores unknown permissions without granting access', () => {
    const unknownOnly = parseAdminProfile({ id: USER_ID, permissions: ['role:manage'] });
    expect(unknownOnly?.capabilities).toEqual([]);
    expect(unknownOnly !== null && hasAnyAdminCapability(unknownOnly)).toBe(false);

    const mixed = parseAdminProfile({
      id: USER_ID,
      permissions: ['role:manage', 'dealer:read'],
    });
    expect(mixed?.capabilities).toEqual(['dealer:read']);
  });

  it('fails closed on malformed ids, permissions, and envelopes', () => {
    expect(parseAdminProfile(null)).toBeNull();
    expect(parseAdminProfile({})).toBeNull();
    expect(parseAdminProfile({ id: 'not-a-uuid', permissions: [] })).toBeNull();
    expect(parseAdminProfile({ id: USER_ID })).toBeNull();
    expect(parseAdminProfile({ id: USER_ID, permissions: 'dealer:read' })).toBeNull();
    expect(parseAdminProfile({ id: USER_ID, permissions: ['dealer:read', 1] })).toBeNull();
  });
});
