'use client';

import { LocaleSwitch } from '../../components/app/LocaleSwitch';
import type { ApiClient } from '../../lib/api/client';
import { useLocale } from '../../providers/LocaleProvider';
import { AdminBreadcrumbs } from './AdminBreadcrumbs';
import { AdminIcon } from './icons';
import type { AdminProfile } from './types';
import { AdminUserMenu } from './AdminUserMenu';

export interface AdminHeaderProps {
  readonly profile: AdminProfile;
  readonly pathname: string;
  readonly menuOpen: boolean;
  readonly onOpenMenu: () => void;
  readonly client?: ApiClient | undefined;
}

export function AdminHeader({
  profile,
  pathname,
  menuOpen,
  onOpenMenu,
  client,
}: AdminHeaderProps) {
  const { dict } = useLocale();
  const isDealerDetail = /^\/admin\/companies\/[^/]+$/.test(pathname.replace(/\/+$/, ''));

  return (
    <header className="admin-header">
      <button
        type="button"
        className="admin-menu-trigger"
        aria-label={dict.admin.openMenu}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        onClick={onOpenMenu}
      >
        <AdminIcon name="menu" size={21} />
      </button>
      {isDealerDetail ? (
        <span className="admin-header-spacer" aria-hidden="true" />
      ) : (
        <AdminBreadcrumbs pathname={pathname} />
      )}
      <div className="admin-header-actions">
        <LocaleSwitch />
        <AdminUserMenu profile={profile} client={client} />
      </div>
    </header>
  );
}
