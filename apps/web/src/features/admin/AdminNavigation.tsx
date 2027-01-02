'use client';

import Link from 'next/link';

import { useLocale } from '../../providers/LocaleProvider';
import { AdminIcon } from './icons';
import { getVisibleAdminNavItems, isAdminNavItemActive } from './navigation';
import type { AdminProfile } from './types';

export interface AdminNavigationProps {
  readonly profile: AdminProfile;
  readonly pathname: string;
  readonly collapsed?: boolean | undefined;
  readonly onNavigate?: (() => void) | undefined;
}

export function AdminNavigation({
  profile,
  pathname,
  collapsed = false,
  onNavigate,
}: AdminNavigationProps) {
  const { dict } = useLocale();
  const items = getVisibleAdminNavItems(profile, dict);

  return (
    <nav className="admin-nav" aria-label={dict.admin.navLabel}>
      <p className="admin-nav-section">{dict.admin.navSection}</p>
      <ul className="admin-nav-list">
        {items.map((item) => {
          const active = isAdminNavItemActive(item, pathname);
          return (
            <li key={item.id}>
              {/* Client-side navigation preserves the in-memory session. */}
              <Link
                href={item.href}
                className={active ? 'admin-nav-link is-active' : 'admin-nav-link'}
                aria-current={active ? 'page' : undefined}
                aria-label={item.label}
                title={collapsed ? item.label : undefined}
                {...(onNavigate !== undefined ? { onClick: onNavigate } : {})}
              >
                <AdminIcon name={item.icon} size={19} />
                <span className="admin-nav-link-label">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
