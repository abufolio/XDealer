'use client';

import type { ReactNode } from 'react';

import type { ApiClient } from '../../lib/api/client';
import { AdminAccessDenied } from './AdminAccessDenied';
import { AdminErrorState } from './AdminErrorState';
import { AdminLoadingState } from './AdminLoadingState';
import { AdminShell } from './AdminShell';
import { hasAnyAdminCapability } from './types';
import type { AdminProfileState } from './useAdminProfile';

export interface AdminAccessBoundaryProps {
  readonly hasSession: boolean;
  readonly state: AdminProfileState;
  readonly refreshProfile: () => void;
  readonly refreshProfileOnForbidden?: (() => void) | undefined;
  readonly client?: ApiClient | undefined;
  readonly children: ReactNode;
}

/**
 * Maps session and permission state to one explicit UI state. Privileged
 * content is only mounted after a valid profile with at least one capability
 * has resolved.
 */
export function AdminAccessBoundary({
  hasSession,
  state,
  refreshProfile,
  refreshProfileOnForbidden,
  client,
  children,
}: AdminAccessBoundaryProps) {
  if (!hasSession || state.status === 'idle' || state.status === 'loading') {
    return <AdminLoadingState />;
  }
  if (state.status === 'error') {
    return <AdminErrorState error={state.error} onRetry={refreshProfile} client={client} />;
  }
  if (!hasAnyAdminCapability(state.profile)) {
    return <AdminAccessDenied client={client} />;
  }
  return (
    <AdminShell
      profile={state.profile}
      client={client}
      refreshProfile={refreshProfile}
      refreshProfileOnForbidden={refreshProfileOnForbidden}
    >
      {children}
    </AdminShell>
  );
}
