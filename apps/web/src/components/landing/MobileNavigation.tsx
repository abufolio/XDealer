'use client';

import { useEffect, useRef } from 'react';
import { NAV_ITEMS } from '../../features/landing/navigation';
import { useLanding } from './context';
import { LanguageSwitch } from './LanguageSwitch';

interface MobileNavigationProps {
  open: boolean;
  onClose: () => void;
}

export function MobileNavigation({ open, onClose }: MobileNavigationProps) {
  const { dict, notify } = useLanding();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    panelRef.current?.querySelector<HTMLElement>('a, button')?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div className="mobile-nav-root">
      <button
        type="button"
        className="mobile-nav-backdrop"
        aria-label={dict.nav.menuClose}
        tabIndex={-1}
        onClick={onClose}
      />
      <div
        id="mobile-navigation"
        ref={panelRef}
        className="mobile-nav-panel"
        role="dialog"
        aria-modal="true"
        aria-label={dict.nav.mobileTitle}
      >
        <div className="mobile-nav-top">
          <span className="mobile-nav-title">{dict.nav.mobileTitle}</span>
          <button
            type="button"
            className="icon-button"
            aria-label={dict.nav.menuClose}
            onClick={onClose}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12" />
              <path d="M18 6L6 18" />
            </svg>
          </button>
        </div>

        <nav aria-label={dict.nav.navLabel} className="mobile-nav-links">
          {NAV_ITEMS.map((item) => (
            <a key={item.key} href={item.href} className="mobile-nav-link" onClick={onClose}>
              {dict.nav[item.key]}
            </a>
          ))}
        </nav>

        <div className="mobile-nav-section">
          <span className="mobile-nav-label">{dict.nav.languageLabel}</span>
          <LanguageSwitch />
        </div>

        <div className="mobile-nav-actions">
          <button
            type="button"
            className="btn btn-secondary btn-block"
            onClick={() => {
              onClose();
              notify(dict.common.loginToast);
            }}
          >
            {dict.nav.login}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={() => {
              onClose();
              notify(dict.common.registerToast);
            }}
          >
            {dict.nav.register}
          </button>
        </div>
      </div>
    </div>
  );
}
