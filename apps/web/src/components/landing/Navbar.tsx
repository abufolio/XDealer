'use client';

import { useCallback, useRef, useState } from 'react';
import { NAV_ITEMS } from '../../features/landing/navigation';
import { useLanding } from './context';
import { Icon } from './Icon';
import { LanguageSwitch } from './LanguageSwitch';
import { Logo } from './Logo';
import { MobileNavigation } from './MobileNavigation';

export function Navbar() {
  const { dict, notify } = useLanding();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  return (
    <>
      <header className="site-header">
        <div className="container navbar">
          <a href="#home" className="logo-link" aria-label="XDealer">
            <Logo />
          </a>

          <nav className="nav-links" aria-label={dict.nav.navLabel}>
            {NAV_ITEMS.map((item) => (
              <a key={item.key} href={item.href} className="nav-link">
                {dict.nav[item.key]}
              </a>
            ))}
          </nav>

          <div className="nav-actions">
            <LanguageSwitch />
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => notify(dict.common.loginToast)}
            >
              {dict.nav.login}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => notify(dict.common.registerToast)}
            >
              {dict.nav.register}
            </button>
          </div>

          <button
            ref={menuButtonRef}
            type="button"
            className="menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="mobile-navigation"
            aria-label={menuOpen ? dict.nav.menuClose : dict.nav.menuOpen}
            onClick={() => setMenuOpen((value) => !value)}
          >
            <Icon name={menuOpen ? 'close' : 'menu'} size={22} />
          </button>
        </div>
      </header>

      <MobileNavigation open={menuOpen} onClose={closeMenu} triggerRef={menuButtonRef} />
    </>
  );
}
