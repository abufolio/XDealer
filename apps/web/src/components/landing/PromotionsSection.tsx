'use client';

import {
  DEMO_PROMOTIONS,
  findDealer,
  findProduct,
} from '../../features/landing/data';
import { formatIsoDate, formatPrice } from '../../features/landing/format';
import { fillTemplate } from '../../messages';
import { useLanding } from './context';
import { Icon } from './Icon';
import { ProductVisual } from './ProductVisual';

export function PromotionsSection() {
  const { dict, locale, notify } = useLanding();

  return (
    <section id="aksiyalar" className="section promo-section">
      <div className="container">
        <div className="section-head section-head-row">
          <div>
            <span className="eyebrow">{dict.promotions.eyebrow}</span>
            <h2 className="section-title">{dict.promotions.title}</h2>
            <p className="section-subtitle">{dict.promotions.subtitle}</p>
          </div>
          <span className="badge badge-neutral sample-badge">{dict.common.sampleBadge}</span>
        </div>

        <div className="promo-grid">
          {DEMO_PROMOTIONS.map((promotion) => {
            const product = findProduct(promotion.productId);
            const dealer = findDealer(promotion.dealerId);
            if (!product || !dealer) {
              return null;
            }
            return (
              <article key={promotion.id} className="promo-card">
                <div className="promo-visual-wrap">
                  <ProductVisual visual={product.visual} className="promo-visual" />
                  <span className="promo-badge">
                    {fillTemplate(dict.promotions.discount, { percent: promotion.discountPercent })}
                  </span>
                </div>

                <div className="promo-body">
                  <h3 className="promo-name">{product.name}</h3>
                  <p className="promo-meta">
                    {product.brand} · {product.size} · {product.packaging[locale]}
                  </p>

                  <div className="promo-prices">
                    <span className="promo-price-block">
                      <span className="promo-price-label">{dict.promotions.promoPriceLabel}</span>
                      <span className="promo-price-new">
                        {formatPrice(promotion.promoPrice)} <small>{dict.common.currency}</small>
                      </span>
                    </span>
                    <span className="promo-price-block">
                      <span className="promo-price-label">{dict.promotions.oldPriceLabel}</span>
                      <span className="promo-price-old">
                        {formatPrice(promotion.oldPrice)} {dict.common.currency}
                      </span>
                    </span>
                  </div>

                  <div className="promo-info">
                    <p>
                      <Icon name="store" size={15} />
                      <span>
                        {dict.promotions.dealerLabel}: {dealer.name}
                      </span>
                    </p>
                    <p>
                      <Icon name="clock" size={15} />
                      <span>
                        {fillTemplate(dict.promotions.validUntil, {
                          date: formatIsoDate(promotion.validUntilIso),
                        })}
                      </span>
                    </p>
                  </div>

                  <button
                    type="button"
                    className="btn btn-secondary btn-block"
                    onClick={() => notify(dict.common.contactToast)}
                  >
                    {dict.promotions.contactCta}
                    <Icon name="arrowRight" size={16} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>

        <p className="section-footnote">{dict.common.demoNotice}</p>
      </div>
    </section>
  );
}
