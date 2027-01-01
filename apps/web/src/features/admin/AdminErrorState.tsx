'use client';

import type { ApiClient } from '../../lib/api/client';
import { getLocalizedApiErrorMessage } from '../../lib/api/error-messages';
import type { ApiError } from '../../lib/api/errors';
import { useLocale } from '../../providers/LocaleProvider';
import { AdminAuthFrame } from './AdminAuthFrame';
import { AdminIcon } from './icons';

export interface AdminErrorStateProps {
  readonly error: ApiError;
  readonly onRetry: () => void;
  readonly client?: ApiClient | undefined;
}

export function AdminErrorState({ error, onRetry, client }: AdminErrorStateProps) {
  const { locale, dict } = useLocale();
  const message = getLocalizedApiErrorMessage(error, locale);

  return (
    <AdminAuthFrame client={client} showLogout>
      <section
        className="admin-state-card admin-state-card-error"
        role="alert"
        aria-labelledby="admin-error-title"
      >
        <span className="admin-state-icon admin-state-icon-danger" aria-hidden="true">
          <AdminIcon name="alert" size={24} />
        </span>
        <h1 id="admin-error-title" className="admin-state-title">
          {dict.admin.errorTitle}
        </h1>
        <p className="admin-state-description">{message}</p>
        <div className="admin-state-actions">
          <button type="button" className="admin-btn admin-btn-primary" onClick={onRetry}>
            <AdminIcon name="refresh" size={17} />
            {dict.admin.retry}
          </button>
        </div>
      </section>
    </AdminAuthFrame>
  );
}
