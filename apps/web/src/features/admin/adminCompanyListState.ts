/**
 * Memory-only dealer list query memory for return navigation.
 *
 * The list query is not sensitive, but it must not leak across sessions.
 * The snapshot is bound to the current authentication session generation and
 * is never written to localStorage, sessionStorage, cookies or the URL.
 */
import { sessionStore } from '../../lib/api/session';
import type { AdminCompanySortField, AdminCompanySortOrder } from '../../lib/api/admin-companies';

export type CompanyStatusFilter =
  | 'all'
  | 'pending'
  | 'verified'
  | 'rejected'
  | 'suspended'
  | 'inactive';

export interface AdminCompanyListMemory {
  readonly searchInput: string;
  readonly statusFilter: CompanyStatusFilter;
  readonly sortBy: AdminCompanySortField;
  readonly sortOrder: AdminCompanySortOrder;
  readonly page: number;
  readonly limit: number;
  readonly scrollY: number;
}

const DEFAULT_MEMORY: AdminCompanyListMemory = {
  searchInput: '',
  statusFilter: 'all',
  sortBy: 'createdAt',
  sortOrder: 'desc',
  page: 1,
  limit: 20,
  scrollY: 0,
};

let snapshot: { readonly generation: number; readonly state: AdminCompanyListMemory } | null = null;

export function readAdminCompanyListMemory(): AdminCompanyListMemory | null {
  if (snapshot === null || snapshot.generation !== sessionStore.getGeneration()) {
    return null;
  }
  return snapshot.state;
}

export function writeAdminCompanyListMemory(
  patch: Partial<AdminCompanyListMemory>,
): void {
  const generation = sessionStore.getGeneration();
  const base =
    snapshot !== null && snapshot.generation === generation ? snapshot.state : DEFAULT_MEMORY;
  snapshot = { generation, state: { ...base, ...patch } };
}

export function resetAdminCompanyListMemory(): void {
  snapshot = null;
}
