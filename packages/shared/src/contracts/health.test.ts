import { describe, expect, it } from 'vitest';

import {
  CORE_DEPENDENCIES,
  OPTIONAL_DEPENDENCIES,
  isCoreDependency,
  isOptionalDependency,
} from './health.js';

describe('readiness contract', () => {
  it('treats the database as the only core dependency', () => {
    expect(CORE_DEPENDENCIES).toEqual(['database']);
    expect(isCoreDependency('database')).toBe(true);
  });

  it('keeps storage as a separate capability, not a core dependency', () => {
    expect(OPTIONAL_DEPENDENCIES).toEqual(['storage']);
    expect(isOptionalDependency('storage')).toBe(true);
    expect(isCoreDependency('storage')).toBe(false);
  });
});
