'use client';

import type { ApiClient } from '../../lib/api/client';
import { useLogout } from '../../features/auth/useLogout';
import { useLocale } from '../../providers/LocaleProvider';
import { Logo } from '../landing/Logo';
import { Button } from '../ui';
import { LocaleSwitch } from './LocaleSwitch';

export interface AppHeaderProps {
  readonly client?: ApiClient | undefined;
  readonly showLogout?: boolean | undefined;
}

export function AppHeader({ client, showLogout = false }: AppHeaderProps) {
  const { dict } = useLocale();
  const { loggingOut, requestLogout } = useLogout(client);

  return (
    <header className="app-header">
      <div className="app-container app-header-inner">
        <a href="/" className="logo-link" aria-label="XDealer">
          <Logo />
        </a>
        <div className="app-header-actions">
          <LocaleSwitch />
          {showLogout && (
            <Button
              variant="secondary"
              size="sm"
              loading={loggingOut}
              loadingLabel={dict.auth.logout}
              onClick={requestLogout}
            >
              {dict.auth.logout}
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}
