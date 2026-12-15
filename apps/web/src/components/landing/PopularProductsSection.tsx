'use client';

import { DEMO_PRODUCTS, findCategory } from '../../features/landing/data';
import { useLanding } from './context';
import { Icon } from './Icon';
import { ProductCard } from './ProductCard';

export function PopularProductsSection() {
  const { dict, locale, selectedCategory, selectCategory, notify } = useLanding();
  const products = selectedCategory
    ? DEMO_PRODUCTS.filter((product) => product.category === selectedCategory)
    : DEMO_PRODUCTS;
  const activeCategory = selectedCategory ? findCategory(selectedCategory) : undefined;

  return (
    <section id="katalog" className="section">
      <div className="container">
        <div className="section-head section-head-row">
          <div>
            <span className="eyebrow">{dict.products.eyebrow}</span>
            <h2 className="section-title">{dict.products.title}</h2>
            <p className="section-subtitle">{dict.products.subtitle}</p>
          </div>
          <span className="badge badge-neutral sample-badge">{dict.common.sampleBadge}</span>
        </div>

        {activeCategory && (
          <div className="active-filter">
            <span>
              {dict.categories.activeFilter}: <strong>{activeCategory.title[locale]}</strong>
            </span>
            <button
              type="button"
              className="filter-clear"
              onClick={() => selectCategory(null)}
            >
              {dict.categories.clearFilter}
            </button>
          </div>
        )}

        {products.length > 0 ? (
          <div className="product-grid">
            {products.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        ) : (
          <p className="empty-state">{dict.products.emptyCategory}</p>
        )}

        <div className="section-cta">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => notify(dict.common.catalogToast)}
          >
            {dict.products.viewAll}
            <Icon name="arrowRight" size={17} />
          </button>
        </div>
      </div>
    </section>
  );
}
