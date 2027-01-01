'use client';

import { useLocale } from '../../providers/LocaleProvider';

/**
 * Neutral skeleton shown while the session or permission profile resolves.
 * It never contains navigation labels, user data, or protected content.
 */
export function AdminLoadingState() {
  const { dict } = useLocale();

  return (
    <div
      className="admin-root admin-loading"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">{dict.admin.loading}</span>
      <div className="admin-loading-shell" aria-hidden="true">
        <div className="admin-loading-sidebar">
          <div className="admin-skel admin-skel-brand" />
          <div className="admin-skel admin-skel-line admin-skel-line-short" />
          <div className="admin-loading-nav">
            <div className="admin-skel admin-skel-nav" />
            <div className="admin-skel admin-skel-nav" />
          </div>
          <div className="admin-skel admin-skel-session" />
        </div>
        <div className="admin-loading-main">
          <div className="admin-loading-header">
            <div className="admin-skel admin-skel-line admin-skel-line-crumb" />
            <div className="admin-loading-header-actions">
              <div className="admin-skel admin-skel-pill" />
              <div className="admin-skel admin-skel-avatar" />
            </div>
          </div>
          <div className="admin-loading-content">
            <div className="admin-skel admin-skel-line admin-skel-title" />
            <div className="admin-skel admin-skel-line admin-skel-subtitle" />
            <div className="admin-loading-grid">
              <div className="admin-skel admin-skel-panel" />
              <div className="admin-skel admin-skel-panel admin-skel-panel-small" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
