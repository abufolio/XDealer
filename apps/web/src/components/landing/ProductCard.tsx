'use client';

import { DEMO_OFFER_PRODUCT_IDS, findCategory } from '../../features/landing/data';
import { formatPrice, getFreshnessState } from '../../features/landing/format';
import type { DemoProduct } from '../../features/landing/types';
import { fillTemplate } from '../../messages';
import { useLanding } from './context';
import { Icon } from './Icon';
import { ProductVisual } from './ProductVisual';

interface ProductCardProps {
  product: DemoProduct;
}

export function ProductCard({ product }: ProductCardProps) {
  const { dict, locale, notify, openComparison } = useLanding();
  const category = findCategory(product.category);
  const hasOffers = DEMO_OFFER_PRODUCT_IDS.has(product.id);
  const freshness = getFreshnessState(product.updatedDaysAgo);
  const updatedLabel =
    product.updatedDaysAgo === 0
      ? dict.products.updatedToday
      : fillTemplate(dict.products.updatedTemplate, { days: product.updatedDaysAgo });

  function handleOpen() {
    if (hasOffers) {
      openComparison(product.id);
    } else {
      notify(dict.products.noOffersToast);
    }
  }

  return (
    <button
      type="button"
      className="product-card"
      onClick={handleOpen}
      aria-label={
        hasOffers ? `${product.name} — ${dict.products.compareAction}` : undefined
      }
    >
      <span className="product-visual">
        <ProductVisual visual={product.visual} className="product-visual-svg" />
        {hasOffers && (
          <span className="product-compare-hint" aria-hidden="true">
            <Icon name="compare" size={15} />
          </span>
        )}
      </span>

      <span className="product-body">
        {category && <span className="product-kicker">{category.title[locale]}</span>}
        <span className="product-name">{product.name}</span>
        <span className="product-meta">
          {product.brand} · {product.size} · {product.packaging[locale]}
        </span>

        <span className="product-offers">
          {hasOffers ? (
            <>
              <Icon name="compare" size={13} />
              {product.dealerCount} {dict.products.offersLabel}
            </>
          ) : (
            dict.common.sampleBadge
          )}
        </span>

        <span className="product-footer">
          <span className="product-price-wrap">
            <span className="product-price-label">{dict.products.priceFrom}</span>
            <span className="product-price">
              {formatPrice(product.lowestPrice)} <small>{dict.common.currency}</small>
            </span>
          </span>
          <span className={`freshness freshness-${freshness}`}>
            <Icon name="clock" size={13} />
            {updatedLabel}
          </span>
        </span>
      </span>
    </button>
  );
}
