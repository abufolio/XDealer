'use client';

import {
  DEMO_PRODUCTS,
  findDealer,
  getOffersForProduct,
} from '../../features/landing/data';
import { formatPrice } from '../../features/landing/format';
import { useLanding } from './context';
import { Icon } from './Icon';
import { ProductSearch } from './ProductSearch';
import { ProductVisual } from './ProductVisual';

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function HeroSection() {
  const { dict, locale } = useLanding();
  const heroProduct = DEMO_PRODUCTS.find((product) => product.id === 'coca-cola-15');
  const heroOffers = getOffersForProduct('coca-cola-15').slice(0, 3);
  const lowestPrice = heroOffers[0]?.price;
  const visual = dict.hero.visual;

  function focusSearch() {
    const input = document.querySelector<HTMLInputElement>('.search-input');
    if (input) {
      input.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'center',
      });
      input.focus({ preventScroll: true });
    }
  }

  return (
    <section id="home" className="hero">
      <div className="container">
        <div className="hero-topline">
          <span className="hero-topline-item">
            <Icon name="mapPin" size={14} />
            {dict.hero.eyebrow}
          </span>
          <span className="hero-legend">
            <span className="hero-legend-label">{dict.hero.rolesLabel}</span>
            <span className="role-tag role-dealer">{dict.hero.roles.dealer}</span>
            <span className="role-tag role-agent">{dict.hero.roles.agent}</span>
            <span className="role-tag role-store">{dict.hero.roles.store}</span>
          </span>
        </div>

        <div className="hero-grid">
          <div className="hero-content">
            <h1 className="hero-title">{dict.hero.title}</h1>
            <p className="hero-desc">{dict.hero.description}</p>

            <div className="hero-ctas">
              <button type="button" className="btn btn-primary btn-lg" onClick={focusSearch}>
                {dict.hero.primaryCta}
                <Icon name="arrowRight" size={18} />
              </button>
              <a href="#dilerlar-uchun" className="btn btn-secondary btn-lg">
                {dict.hero.secondaryCta}
              </a>
            </div>

            <ul className="hero-trust">
              {dict.hero.trust.map((item) => (
                <li key={item} className="hero-trust-item">
                  <span className="hero-trust-icon">
                    <Icon name="check" size={13} />
                  </span>
                  {item}
                </li>
              ))}
            </ul>
          </div>

          <div className="hero-search">
            <ProductSearch />
          </div>

          <div className="hero-visual">
            <aside className="market-board" aria-label={visual.offersTitle}>
              <div className="market-board-head">
                <span className="market-board-label">XDealer</span>
                <span className="market-board-stamp">{dict.common.sampleBadge}</span>
              </div>

              <div className="market-product">
                {heroProduct && (
                  <ProductVisual visual={heroProduct.visual} className="market-product-visual" />
                )}
                <div>
                  <p className="market-product-name">{visual.productName}</p>
                  <p className="market-product-meta">
                    {heroProduct?.brand} · {visual.productMeta}
                  </p>
                  <span className="market-fresh">
                    <Icon name="clock" size={13} />
                    {visual.updatedToday}
                  </span>
                </div>
              </div>

              <div className="market-offers-head">
                <span>{visual.offersTitle}</span>
                <Icon name="compare" size={16} />
              </div>

              <ul className="market-offers">
                {heroOffers.map((offer) => {
                  const dealer = findDealer(offer.dealerId);
                  const isLowest = offer.price === lowestPrice;
                  return (
                    <li
                      key={offer.id}
                      className={isLowest ? 'market-offer market-offer-lowest' : 'market-offer'}
                    >
                      <div className="market-offer-main">
                        <span className="market-offer-dealer">
                          {dealer?.name ?? offer.unit[locale]}
                          {dealer?.verified && (
                            <span className="verified-mini" title={dict.common.verified}>
                              <Icon name="shield" size={12} />
                              {dict.common.verified}
                            </span>
                          )}
                        </span>
                        <span className="market-offer-meta">
                          {visual.minimal}: {offer.minOrder[locale]}
                        </span>
                      </div>
                      <div className="market-offer-price-wrap">
                        {isLowest && <span className="market-lowest-tag">{visual.lowest}</span>}
                        <span className="market-offer-price">
                          {formatPrice(offer.price)} <small>{dict.common.currency}</small>
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <p className="visual-note">{visual.note}</p>
            </aside>
          </div>
        </div>
      </div>
    </section>
  );
}
