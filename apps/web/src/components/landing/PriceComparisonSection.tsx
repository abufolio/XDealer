'use client';

import {
  findDealer,
  findProduct,
  getOffersForProduct,
  getProductsWithOffers,
} from '../../features/landing/data';
import { useLanding } from './context';
import { DealerOfferCard } from './DealerOfferCard';
import { Icon } from './Icon';
import { ProductVisual } from './ProductVisual';

export function PriceComparisonSection() {
  const { dict, locale, compareProductId, openComparison } = useLanding();
  const products = getProductsWithOffers();
  const product = findProduct(compareProductId) ?? products[0];

  if (product === undefined) {
    return null;
  }

  const offers = getOffersForProduct(product.id);
  const lowestPrice = offers[0]?.price;

  return (
    <section id="solishtirish" className="section comparison-section">
      <div className="container">
        <div className="section-head">
          <span className="eyebrow">{dict.comparison.eyebrow}</span>
          <h2 className="section-title">{dict.comparison.title}</h2>
          <p className="section-subtitle">{dict.comparison.subtitle}</p>
        </div>

        <div className="comparison-panel">
          <div className="comparison-toolbar">
            <div className="comparison-tabs-wrap">
              <span className="comparison-tabs-label">{dict.comparison.selectProduct}</span>
              <div className="comparison-tabs" role="group" aria-label={dict.comparison.selectProduct}>
                {products.map((item) => {
                  const active = item.id === product.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={active ? 'compare-tab is-active' : 'compare-tab'}
                      aria-pressed={active}
                      onClick={() => openComparison(item.id)}
                    >
                      {item.name}
                    </button>
                  );
                })}
              </div>
            </div>
            <span className="badge badge-neutral sample-badge">{dict.common.sampleBadge}</span>
          </div>

          <div className="comparison-product">
            <ProductVisual visual={product.visual} className="comparison-product-visual" />
            <div>
              <h3 className="comparison-product-name">{product.name}</h3>
              <p className="comparison-product-meta">
                {product.brand} · {product.size} · {product.packaging[locale]}
              </p>
              <p className="comparison-product-unit">
                <Icon name="compare" size={15} />
                {offers[0]?.unit[locale]}
              </p>
            </div>
          </div>

          <div className="comparison-notice" role="note">
            <Icon name="shield" size={17} />
            <span>{dict.comparison.unitNotice}</span>
          </div>

          <div className="comparison-table-head" aria-hidden="true">
            <span>{dict.comparison.columns.dealer}</span>
            <span>{dict.comparison.columns.price}</span>
            <span>{dict.comparison.columns.minOrder}</span>
            <span>{dict.comparison.columns.region}</span>
            <span>{dict.comparison.columns.updated}</span>
            <span>{dict.comparison.columns.actions}</span>
          </div>

          <ul className="offer-list">
            {offers.map((offer) => {
              const dealer = findDealer(offer.dealerId);
              if (!dealer) {
                return null;
              }
              return (
                <DealerOfferCard
                  key={offer.id}
                  offer={offer}
                  dealer={dealer}
                  isLowest={offer.price === lowestPrice}
                />
              );
            })}
          </ul>

          <p className="comparison-footnote">{dict.comparison.sampleNote}</p>
        </div>
      </div>
    </section>
  );
}
