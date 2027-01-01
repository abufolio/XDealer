'use client';

import { createContext, useContext, type ReactNode } from 'react';

import type { AdminProfile } from './types';

const AdminProfileContext = createContext<AdminProfile | null>(null);
const AdminRefreshContext = createContext<(() => void) | null>(null);

export function AdminProfileProvider({
  profile,
  refreshProfile,
  children,
}: Readonly<{
  profile: AdminProfile;
  refreshProfile?: (() => void) | undefined;
  children: ReactNode;
}>) {
  return (
    <AdminRefreshContext.Provider value={refreshProfile ?? null}>
      <AdminProfileContext.Provider value={profile}>{children}</AdminProfileContext.Provider>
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
