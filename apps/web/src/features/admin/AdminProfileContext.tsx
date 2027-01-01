'use client';

import { createContext, useContext, type ReactNode } from 'react';

import type { AdminProfile } from './types';

const AdminProfileContext = createContext<AdminProfile | null>(null);

export function AdminProfileProvider({
  profile,
  children,
}: Readonly<{ profile: AdminProfile; children: ReactNode }>) {
  return <AdminProfileContext.Provider value={profile}>{children}</AdminProfileContext.Provider>;
}

export function useAdminProfileContext(): AdminProfile {
  const profile = useContext(AdminProfileContext);
  if (profile === null) {
    throw new Error('useAdminProfileContext must be used inside the admin shell.');
  }
  return profile;
}
