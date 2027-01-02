'use client';

import type { ApiClient } from '../../lib/api/client';
import { useLocale } from '../../providers/LocaleProvider';
import { AdminAuthFrame } from './AdminAuthFrame';
import { AdminIcon } from './icons';

export interface AdminAccessDeniedProps {
  readonly client?: ApiClient | undefined;
}

export function AdminAccessDenied({ client }: AdminAccessDeniedProps) {
  const { dict } = useLocale();

  return (
    <AdminAuthFrame client={client} showLogout>
      <section className="admin-state-card" aria-labelledby="admin-denied-title">
        <span className="admin-state-icon admin-state-icon-warning" aria-hidden="true">
          <AdminIcon name="lock" size={24} />
        </span>
        <h1 id="admin-denied-title" className="admin-state-title">
          {dict.admin.accessDeniedTitle}
        </h1>
        <p className="admin-state-description">{dict.admin.accessDeniedDescription}</p>
        <div className="admin-state-actions">
          <a href="/" className="admin-btn admin-btn-primary">
            {dict.admin.backToHome}
            <AdminIcon name="arrowRight" size={17} />
          </a>
        </div>
      </section>
    </AdminAuthFrame>
  );
}
