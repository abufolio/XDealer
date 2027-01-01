'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';

import { useLocale } from '../../providers/LocaleProvider';
import type { ApiClient } from '../../lib/api/client';
import { useLogout } from '../auth/useLogout';
import { AdminIcon } from './icons';
import type { AdminProfile } from './types';

export interface AdminUserMenuProps {
  readonly profile: AdminProfile;
  readonly client?: ApiClient | undefined;
}

export function AdminUserMenu({ profile, client }: AdminUserMenuProps) {
  const { dict } = useLocale();
  const { loggingOut, requestLogout } = useLogout(client);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handlePointerDown = (event: MouseEvent): void => {
      if (containerRef.current !== null && !containerRef.current.contains(event.target as Node)) {
        close(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close(true);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, close]);

  const capabilities = [
    profile.canReadDealers ? dict.admin.capabilityReadTitle : null,
    profile.canModerateDealers ? dict.admin.capabilityModerateTitle : null,
  ].filter((item): item is string => item !== null);

  return (
    <div className="admin-account" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        className="admin-account-trigger"
        aria-expanded={open}
        aria-haspopup="true"
        aria-controls={panelId}
        aria-label={dict.admin.account}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="admin-account-avatar" aria-hidden="true">
          <AdminIcon name="user" size={18} />
        </span>
        <span className="admin-account-label" aria-hidden="true">
          {dict.admin.account}
        </span>
        <AdminIcon name="chevronDown" size={16} className="admin-account-chevron" />
      </button>
      {open && (
        <div
          id={panelId}
          className="admin-account-panel"
          role="region"
          aria-label={dict.admin.accountMenu}
        >
          <div className="admin-account-summary">
            <span className="admin-account-summary-icon" aria-hidden="true">
              <AdminIcon name="shield" size={18} />
            </span>
            <div>
              <p className="admin-account-title">{dict.admin.sessionLabel}</p>
              <p className="admin-account-status">{dict.admin.sessionActive}</p>
            </div>
          </div>
          <div className="admin-account-capabilities">
            <p className="admin-account-section-label">{dict.admin.capabilitiesLabel}</p>
            <ul className="admin-account-cap-list">
              {capabilities.map((label) => (
                <li key={label} className="admin-account-cap-item">
                  <AdminIcon name="check" size={14} />
                  <span>{label}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="admin-account-footer">
            <button
              type="button"
              className="admin-account-logout"
              onClick={() => {
                setOpen(false);
                requestLogout();
              }}
              disabled={loggingOut}
            >
              <AdminIcon name="logout" size={17} />
              {dict.admin.logout}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
