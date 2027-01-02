'use client';

import { createContext, useContext, type ReactNode } from 'react';

import type { AdminProfile } from './types';

const AdminProfileContext = createContext<AdminProfile | null>(null);
const AdminRefreshContext = createContext<(() => void) | null>(null);
const AdminForbiddenRefreshContext = createContext<(() => void) | null>(null);

export function AdminProfileProvider({
  profile,
  refreshProfile,
  refreshProfileOnForbidden,
  children,
}: Readonly<{
  profile: AdminProfile;
  refreshProfile?: (() => void) | undefined;
  refreshProfileOnForbidden?: (() => void) | undefined;
  children: ReactNode;
}>) {
  return (
    <AdminRefreshContext.Provider value={refreshProfile ?? null}>
      <AdminForbiddenRefreshContext.Provider value={refreshProfileOnForbidden ?? null}>
        <AdminProfileContext.Provider value={profile}>{children}</AdminProfileContext.Provider>
      </AdminForbiddenRefreshContext.Provider>
    </AdminRefreshContext.Provider>
  );
}

export function useAdminProfileContext(): AdminProfile {
  const profile = useContext(AdminProfileContext);
  if (profile === null) {
    throw new Error('useAdminProfileContext must be used inside the admin shell.');
  }
  return profile;
}

export function useAdminRefresh(): (() => void) | null {
  return useContext(AdminRefreshContext);
}

/**
 * Bounded profile refresh for a dealer-list 403. It refreshes the profile at
 * most once per session generation or user-initiated lifecycle refresh, which
 * stops an unchanged `/auth/me` response from causing a request loop.
 */
export function useAdminForbiddenRefresh(): (() => void) | null {
  return useContext(AdminForbiddenRefreshContext);
}
