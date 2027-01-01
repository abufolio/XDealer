'use client';

import { Logo } from '../../components/landing/Logo';
import { useLocale } from '../../providers/LocaleProvider';
import { AdminIcon } from './icons';
import { AdminNavigation } from './AdminNavigation';
import type { AdminProfile } from './types';

export interface AdminSidebarProps {
  readonly profile: AdminProfile;
  readonly pathname: string;
  readonly collapsed: boolean;
  readonly onToggleCollapsed: () => void;
}

export function AdminSidebar({
  profile,
  pathname,
  collapsed,
  onToggleCollapsed,
}: AdminSidebarProps) {
  const { dict } = useLocale();

  return (
    <aside
      className={collapsed ? 'admin-sidebar is-collapsed' : 'admin-sidebar'}
      aria-label={dict.admin.sidebarLabel}
    >
      <div className="admin-sidebar-brand-wrap">
        <a
          href="/admin"
          className="admin-sidebar-brand"
          aria-label="XDealer"
        >
          <Logo />
        </a>
      </div>
      <AdminNavigation profile={profile} pathname={pathname} collapsed={collapsed} />
      <div className="admin-sidebar-footer">
        <div className="admin-sidebar-session" title={dict.admin.sessionActive}>
          <span className="admin-sidebar-session-icon" aria-hidden="true">
            <AdminIcon name="user" size={17} />
          </span>
          <span className="admin-sidebar-session-copy">
            <span className="admin-sidebar-session-title">{dict.admin.sessionActive}</span>
          </span>
        </div>
        <button
          type="button"
          className="admin-sidebar-toggle"
          onClick={onToggleCollapsed}
          aria-label={collapsed ? dict.admin.expand : dict.admin.collapse}
          title={collapsed ? dict.admin.expand : dict.admin.collapse}
        >
          <AdminIcon name={collapsed ? 'expand' : 'collapse'} size={19} />
          <span className="admin-sidebar-toggle-label">
            {collapsed ? dict.admin.expand : dict.admin.collapse}
          </span>
        </button>
      </div>
    </aside>
  );
}
