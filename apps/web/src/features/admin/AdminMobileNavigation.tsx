'use client';

import { Dialog } from '../../components/ui';
import { Logo } from '../../components/landing/Logo';
import type { ApiClient } from '../../lib/api/client';
import { useLocale } from '../../providers/LocaleProvider';
import { useLogout } from '../auth/useLogout';
import { AdminIcon } from './icons';
import { AdminNavigation } from './AdminNavigation';
import type { AdminProfile } from './types';

export interface AdminMobileNavigationProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly profile: AdminProfile;
  readonly pathname: string;
  readonly client?: ApiClient | undefined;
}

export function AdminMobileNavigation({
  open,
  onClose,
  profile,
  pathname,
  client,
}: AdminMobileNavigationProps) {
  const { dict } = useLocale();
  const { loggingOut, requestLogout } = useLogout(client);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={dict.admin.mobileNavTitle}
      closeLabel={dict.admin.closeMenu}
      backdropClassName="admin-drawer-backdrop"
      className="admin-drawer"
    >
      <div className="admin-drawer-content">
        <div className="admin-drawer-brand">
          <Logo />
          <span className="admin-drawer-brand-name">XDealer</span>
        </div>
        <AdminNavigation
          profile={profile}
          pathname={pathname}
          collapsed={false}
          onNavigate={onClose}
        />
        <div className="admin-drawer-footer">
          <div className="admin-drawer-session">
            <span className="admin-drawer-session-icon" aria-hidden="true">
              <AdminIcon name="user" size={17} />
            </span>
            <span>{dict.admin.sessionActive}</span>
          </div>
          <button
            type="button"
            className="admin-drawer-logout"
            onClick={requestLogout}
            disabled={loggingOut}
          >
            <AdminIcon name="logout" size={17} />
            {dict.admin.logout}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
