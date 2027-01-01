'use client';

import type { ReactNode } from 'react';

import type { ApiClient } from '../../lib/api/client';
import { useRequireSession } from '../auth/useRequireSession';
import { AdminAccessBoundary } from './AdminAccessBoundary';
import { useAdminProfile } from './useAdminProfile';

export interface AdminAppProps {
  readonly children: ReactNode;
  readonly client?: ApiClient | undefined;
}

/**
 * Admin frontend entry orchestration:
 * session guard -> GET /auth/me -> explicit loading/error/denied/ready state.
 */
export function AdminApp({ children, client }: AdminAppProps) {
  const hasSession = useRequireSession('/admin');
  const { state, refreshProfile } = useAdminProfile({ client });

  return (
    <AdminAccessBoundary
      hasSession={hasSession}
      state={state}
      refreshProfile={refreshProfile}
      client={client}
    >
      {children}
    </AdminAccessBoundary>
  );
}
