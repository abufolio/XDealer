'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';

import type { ApiClient } from '../../lib/api/client';
import { useLocale } from '../../providers/LocaleProvider';
import { AdminHeader } from './AdminHeader';
import { AdminMobileNavigation } from './AdminMobileNavigation';
import { AdminProfileProvider } from './AdminProfileContext';
import { AdminSidebar } from './AdminSidebar';
import type { AdminProfile } from './types';

export interface AdminShellProps {
  readonly profile: AdminProfile;
  readonly client?: ApiClient | undefined;
  readonly refreshProfile?: (() => void) | undefined;
  readonly refreshProfileOnForbidden?: (() => void) | undefined;
  readonly children: ReactNode;
}

export function AdminShell({
  profile,
  client,
  refreshProfile,
  refreshProfileOnForbidden,
  children,
}: AdminShellProps) {
  const { dict } = useLocale();
  const pathname = usePathname() ?? '/admin';
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  return (
    <AdminProfileProvider
      profile={profile}
      refreshProfile={refreshProfile}
      refreshProfileOnForbidden={refreshProfileOnForbidden}
    >
      <div className="admin-root">
        <a className="admin-skip-link" href="#admin-main">
          {dict.admin.skipToContent}
        </a>
        <div className={collapsed ? 'admin-shell is-collapsed' : 'admin-shell'}>
          <AdminSidebar
            profile={profile}
            pathname={pathname}
            collapsed={collapsed}
            onToggleCollapsed={() => setCollapsed((current) => !current)}
          />
          <div className="admin-main">
            <AdminHeader
              profile={profile}
              pathname={pathname}
              menuOpen={mobileOpen}
              onOpenMenu={() => setMobileOpen(true)}
              client={client}
            />
            <main id="admin-main" className="admin-content" tabIndex={-1}>
              {children}
            </main>
          </div>
        </div>
        <AdminMobileNavigation
          open={mobileOpen}
          onClose={() => setMobileOpen(false)}
          profile={profile}
          pathname={pathname}
          client={client}
        />
      </div>
    </AdminProfileProvider>
  );
}
