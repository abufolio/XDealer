import { afterEach, describe, expect, it } from 'vitest';

import { sessionStore } from '../../lib/api/session';
import {
  readAdminCompanyListMemory,
  resetAdminCompanyListMemory,
  writeAdminCompanyListMemory,
} from './adminCompanyListState';

function establish(token: string) {
  sessionStore.establish({
    accessToken: token,
    refreshToken: `refresh-${token}`,
    expiresIn: 900,
  });
}

afterEach(() => {
  resetAdminCompanyListMemory();
  sessionStore.clear();
});

describe('admin dealer list memory', () => {
  it('restores the list query within the same session generation', () => {
    establish('access-1');
    writeAdminCompanyListMemory({
      searchInput: 'Alpha',
      statusFilter: 'pending',
      sortBy: 'name',
      sortOrder: 'asc',
      page: 2,
      limit: 50,
    });
    writeAdminCompanyListMemory({ scrollY: 320 });
    expect(readAdminCompanyListMemory()).toEqual({
      searchInput: 'Alpha',
      statusFilter: 'pending',
      sortBy: 'name',
      sortOrder: 'asc',
      page: 2,
      limit: 50,
      scrollY: 320,
    });
  });

  it('does not leak list state into a new login session', () => {
    establish('access-1');
    writeAdminCompanyListMemory({ searchInput: 'Secret query', page: 3, scrollY: 120 });
    sessionStore.clear();
    expect(readAdminCompanyListMemory()).toBeNull();
    establish('access-2');
    expect(readAdminCompanyListMemory()).toBeNull();
  });

  it('keeps unrelated fields when a later update is partial', () => {
    establish('access-1');
    writeAdminCompanyListMemory({ page: 4, limit: 100 });
    writeAdminCompanyListMemory({ scrollY: 700 });
    const memory = readAdminCompanyListMemory();
    expect(memory).not.toBeNull();
    expect(memory?.page).toBe(4);
    expect(memory?.limit).toBe(100);
    expect(memory?.scrollY).toBe(700);
    expect(memory?.statusFilter).toBe('all');
  });
});
