'use client';

import { DEMO_CATEGORIES } from '../../features/landing/data';
import { NAV_ITEMS } from '../../features/landing/navigation';
import { fillTemplate } from '../../messages';
import { useLanding } from './context';
import { Icon } from './Icon';
import { Logo } from './Logo';

export function Footer() {
  const { dict, locale, notify, selectCategory } = useLanding();
  const year = new Date().getFullYear();

  return (
    <footer className="site-footer">
      <div className="container">
        <div className="footer-grid">
          <div className="footer-brand">
            <a href="#home" className="logo-link" aria-label="XDealer">
              <Logo />
            </a>
            <p className="footer-desc">{dict.footer.description}</p>
            <p className="footer-demo-note">{dict.footer.demoNote}</p>
          </div>

          <div className="footer-col">
            <h2 className="footer-title">{dict.footer.navTitle}</h2>
            <ul className="footer-links">
              {NAV_ITEMS.map((item) => (
                <li key={item.key}>
                  <a href={item.href} className="footer-link">
                    {dict.nav[item.key]}
                  </a>
                </li>
              ))}
              <li>
                <a href="#solishtirish" className="footer-link">
                  {dict.comparison.eyebrow}
                </a>
              </li>
              <li>
                <a href="#aksiyalar" className="footer-link">
                  {dict.promotions.title}
                </a>
              </li>
            </ul>
          </div>

          <div className="footer-col">
            <h2 className="footer-title">{dict.footer.categoriesTitle}</h2>
            <ul className="footer-links">
              {DEMO_CATEGORIES.map((category) => (
                <li key={category.id}>
                  <button
                    type="button"
                    className="footer-link footer-link-button"
                    onClick={() => selectCategory(category.id)}
                  >
                    {category.title[locale]}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="footer-col">
            <h2 className="footer-title">{dict.footer.dealersTitle}</h2>
            <ul className="footer-links">
              <li>
                <button
                  type="button"
                  className="footer-link footer-link-button"
                  onClick={() => notify(dict.common.registerToast)}
                >
                  {dict.footer.dealerRegister}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className="footer-link footer-link-button"
                  onClick={() => notify(dict.common.loginToast)}
                >
                  {dict.footer.dealerLogin}
                </button>
              </li>
              <li>
                <a href="#dilerlar-uchun" className="footer-link">
                  {dict.dealerCta.eyebrow}
                </a>
              </li>
            </ul>

            <h2 className="footer-title footer-title-contact">{dict.footer.contactTitle}</h2>
            <ul className="footer-contact">
              <li>
                <Icon name="phone" size={15} />
                <span>
                  <span className="footer-contact-label">{dict.footer.phoneLabel}:</span>{' '}
                  {dict.footer.phonePlaceholder}
                </span>
              </li>
              <li>
                <Icon name="send" size={15} />
                <span>
                  <span className="footer-contact-label">{dict.footer.telegramLabel}:</span>{' '}
                  {dict.footer.telegramPlaceholder}
                </span>
              </li>
              <li>
                <Icon name="message" size={15} />
                <span>
                  <span className="footer-contact-label">{dict.footer.emailLabel}:</span>{' '}
                  {dict.footer.emailPlaceholder}
                </span>
              </li>
            </ul>
          </div>
        </div>

        <div className="footer-bottom">
          <p className="footer-copyright">
            {fillTemplate(dict.footer.copyright, { year })}
          </p>
          <div className="footer-legal">
            <button
              type="button"
              className="footer-link footer-link-button"
              onClick={() => notify(dict.common.privacyToast)}
            >
              {dict.footer.privacy}
            </button>
            <button
              type="button"
              className="footer-link footer-link-button"
              onClick={() => notify(dict.common.termsToast)}
            >
              {dict.footer.terms}
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
