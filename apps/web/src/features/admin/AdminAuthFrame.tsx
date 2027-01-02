'use client';

import type { ReactNode } from 'react';

import { LocaleSwitch } from '../../components/app/LocaleSwitch';
import { Logo } from '../../components/landing/Logo';
import { Button } from '../../components/ui';
import type { ApiClient } from '../../lib/api/client';
import { useLocale } from '../../providers/LocaleProvider';
import { useLogout } from '../auth/useLogout';
import { AdminIcon } from './icons';

export interface AdminAuthFrameProps {
  readonly children: ReactNode;
  readonly client?: ApiClient | undefined;
  readonly showLogout?: boolean | undefined;
}

/**
 * Standalone frame for loading, denied, and error states. It contains no
 * administrative navigation or protected content.
 */
export function AdminAuthFrame({ children, client, showLogout = false }: AdminAuthFrameProps) {
  const { dict } = useLocale();
  const { loggingOut, requestLogout } = useLogout(client);

  return (
    <div className="admin-root admin-frame">
      <header className="admin-frame-header">
        <a href="/" className="admin-brand-link" aria-label="XDealer">
          <span className="admin-brand admin-brand-light">
            <Logo />
          </span>
        </a>
        <div className="admin-frame-actions">
          <LocaleSwitch />
          {showLogout && (
            <Button
              variant="ghost"
              size="sm"
              className="admin-frame-logout"
              loading={loggingOut}
              loadingLabel={dict.admin.logout}
              aria-label={dict.admin.logout}
              onClick={requestLogout}
            >
              <AdminIcon name="logout" size={17} />
              <span className="admin-logout-label">{dict.admin.logout}</span>
            </Button>
          )}
        </div>
      </header>
      <main id="admin-main" className="admin-frame-main">
        {children}
      </main>
    </div>
  );
}
